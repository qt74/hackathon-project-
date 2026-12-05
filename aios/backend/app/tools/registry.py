"""Tool dispatch with permission, approval and budget enforcement.

The runtime refuses, in this order:
 1. emergency stop engaged
 2. the calling agent does not hold the tool
 3. the tool is forbidden to all agents
 4. the tool needs an approval and no valid approval token was supplied
 5. the tool is not configured (no credential) — fails closed, never simulates
 6. the spend would breach a hard budget limit
"""
from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import budget, events
from ..agents.catalog import AGENTS_BY_SLUG, AgentDef
from ..config import get_settings
from ..models import (
    Agent,
    Approval,
    Business,
    Campaign,
    Competitor,
    CompetitorObservation,
    Experiment,
    Integration,
    Metric,
    Product,
    Report,
    Task,
    Weakness,
)
from ..security import audit
from . import analysis, competitive
from ..agents.tools_spec import FORBIDDEN_FOR_AGENTS, TOOLS


class ToolError(RuntimeError):
    code = "tool_error"


class ToolDenied(ToolError):
    code = "denied"


class ApprovalRequired(ToolError):
    code = "approval_required"

    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind


class NotConfigured(ToolError):
    code = "not_configured"

    def __init__(self, provider: str, required_env: list[str], message: str):
        super().__init__(message)
        self.provider = provider
        self.required_env = required_env


@dataclass
class ToolContext:
    db: Session
    business: Business
    agent_row: Agent | None = None
    agent_def: AgentDef | None = None
    task: Task | None = None
    actor: str = "system"
    approval: Approval | None = None
    calls: list[dict] = field(default_factory=list)

    @property
    def slug(self) -> str:
        return self.agent_def.slug if self.agent_def else (self.agent_row.slug if self.agent_row else "system")


Impl = Callable[[ToolContext, dict], Any]
IMPL: dict[str, Impl] = {}


def tool_impl(name: str):
    def deco(fn: Impl) -> Impl:
        IMPL[name] = fn
        return fn

    return deco


# ---------------------------------------------------------------------------
# Memory
# ---------------------------------------------------------------------------
@tool_impl("memory.search")
async def _memory_search(ctx: ToolContext, args: dict):
    from ..memory.store import search

    return {
        "results": await search(
            ctx.db,
            business_id=ctx.business.id,
            query=str(args.get("query", ""))[:1000],
            kinds=args.get("kinds"),
            limit=min(int(args.get("limit", 8)), 20),
        )
    }


@tool_impl("memory.write")
async def _memory_write(ctx: ToolContext, args: dict):
    from ..memory.store import write_doc

    doc = await write_doc(
        ctx.db,
        business_id=ctx.business.id,
        kind=str(args.get("kind", "result")),
        title=str(args.get("title", "Untitled"))[:300],
        body=str(args.get("body", "")),
        source=f"agent:{ctx.slug}",
        source_url=args.get("source_url"),
        confidence=float(args.get("confidence", 0.7)),
        data_quality=str(args.get("data_quality", "estimate")),
        locale=str(args.get("locale", "en")),
        tags=args.get("tags") or [],
        meta={"agent": ctx.slug, "task_id": str(ctx.task.id) if ctx.task else None},
    )
    return {"doc_id": str(doc.id), "title": doc.title}


# ---------------------------------------------------------------------------
# Business data (read)
# ---------------------------------------------------------------------------
@tool_impl("metrics.read")
async def _metrics_read(ctx: ToolContext, args: dict):
    keys = args.get("metric_keys") or analysis.CORE_METRICS
    days = min(int(args.get("days", 60)), 400)
    if args.get("series"):
        return {
            "series": {
                k: analysis.metric_series(ctx.db, ctx.business.id, k, days=days) for k in keys[:12]
            }
        }
    return {"snapshot": analysis.metric_snapshot(ctx.db, ctx.business.id, keys, days=days)}


@tool_impl("metrics.write")
async def _metrics_write(ctx: ToolContext, args: dict):
    key = str(args["metric_key"])[:64]
    start = args.get("period_start")
    ps = datetime.fromisoformat(start) if start else datetime.now(timezone.utc)
    if ps.tzinfo is None:
        ps = ps.replace(tzinfo=timezone.utc)
    pe = ps
    existing = ctx.db.scalars(
        select(Metric).where(
            Metric.business_id == ctx.business.id,
            Metric.metric_key == key,
            Metric.period_start == ps,
            Metric.grain == str(args.get("grain", "day")),
        )
    ).first()
    dq = str(args.get("data_quality", "estimate"))
    value = args.get("value")
    row = existing or Metric(
        business_id=ctx.business.id, metric_key=key, period_start=ps, period_end=pe,
        grain=str(args.get("grain", "day")),
    )
    row.value = float(value) if value is not None else None
    row.unit = str(args.get("unit", "QAR"))[:24]
    row.data_quality = dq if value is not None else "unavailable"
    row.source = f"agent:{ctx.slug}"
    row.note = str(args.get("note", ""))[:500] or None
    if not existing:
        ctx.db.add(row)
    ctx.db.flush()
    return {"metric_key": key, "value": row.value, "data_quality": row.data_quality}


@tool_impl("products.read")
async def _products_read(ctx: ToolContext, args: dict):
    view = args.get("view", "health")
    if view == "margin":
        return analysis.margin_health(ctx.db, ctx.business.id)
    if view == "list":
        rows = ctx.db.scalars(
            select(Product).where(Product.business_id == ctx.business.id).limit(300)
        ).all()
        return {
            "products": [
                {
                    "sku": p.sku, "name": p.name, "name_ar": p.name_ar, "category": p.category,
                    "price_qar": float(p.price_qar or 0), "cost_qar": float(p.cost_qar or 0),
                    "stock_on_hand": p.stock_on_hand, "reorder_point": p.reorder_point,
                    "units_sold_30d": p.units_sold_30d, "data_quality": p.data_quality,
                    "attributes": p.attributes,
                }
                for p in rows
            ]
        }
    return analysis.inventory_health(ctx.db, ctx.business.id)


@tool_impl("products.write")
async def _products_write(ctx: ToolContext, args: dict):
    sku = str(args["sku"])
    p = ctx.db.scalars(
        select(Product).where(Product.business_id == ctx.business.id, Product.sku == sku)
    ).first()
    if p is None:
        raise ToolError(f"unknown SKU '{sku}'")
    allowed = {"name", "name_ar", "category", "brand", "reorder_point", "attributes", "active"}
    blocked = sorted(set(args) - allowed - {"sku"})
    changed = {}
    for k in allowed & set(args):
        setattr(p, k, args[k])
        changed[k] = args[k]
    ctx.db.flush()
    return {
        "sku": sku,
        "changed": changed,
        "blocked_fields": blocked,
        "note": "price_qar and cost_qar cannot be changed here — use pricing.change, which "
                "requires an owner approval.",
    }


@tool_impl("finance.read")
async def _finance_read(ctx: ToolContext, args: dict):
    return {
        "budget": budget.position(ctx.db, ctx.business.id),
        "spend": budget.spend_breakdown(ctx.db, ctx.business.id, days=min(int(args.get("days", 30)), 180)),
        "margin": analysis.margin_health(ctx.db, ctx.business.id),
    }


@tool_impl("campaigns.read")
async def _campaigns_read(ctx: ToolContext, args: dict):
    rows = ctx.db.scalars(
        select(Campaign).where(Campaign.business_id == ctx.business.id).order_by(Campaign.created_at.desc()).limit(50)
    ).all()
    return {
        "campaigns": [
            {
                "id": str(c.id), "name": c.name, "channel": c.channel, "status": c.status,
                "budget_qar": float(c.budget_qar or 0), "spent_qar": float(c.spent_qar or 0),
                "kpis": c.kpis, "performance": c.performance,
                "start_date": c.start_date.isoformat() if c.start_date else None,
                "end_date": c.end_date.isoformat() if c.end_date else None,
            }
            for c in rows
        ]
    }


@tool_impl("campaigns.write")
async def _campaigns_write(ctx: ToolContext, args: dict):
    c = Campaign(
        business_id=ctx.business.id,
        name=str(args.get("name", "Untitled campaign"))[:240],
        objective=args.get("objective"),
        channel=str(args.get("channel", "instagram"))[:48],
        locale=str(args.get("locale", "both"))[:8],
        budget_qar=float(args.get("budget_qar", 0)),
        status="draft",
        kpis=args.get("kpis") or {},
        brief=args.get("brief") or {},
    )
    ctx.db.add(c)
    ctx.db.flush()
    return {
        "campaign_id": str(c.id),
        "status": "draft",
        "note": "Created as a draft. Launching it requires an 'ads' approval.",
    }


# ---------------------------------------------------------------------------
# Competitive intelligence
# ---------------------------------------------------------------------------
@tool_impl("competitors.read")
async def _competitors_read(ctx: ToolContext, args: dict):
    return competitive.score_all(ctx.db, business_id=ctx.business.id, persist=False)


@tool_impl("competitors.observe")
async def _competitors_observe(ctx: ToolContext, args: dict):
    name = str(args.get("competitor", "")).strip()
    comp = ctx.db.scalars(
        select(Competitor).where(Competitor.business_id == ctx.business.id, Competitor.name == name)
    ).first()
    if comp is None:
        raise ToolError(f"unknown competitor '{name}' — add it first")
    dim = str(args.get("dimension", ""))
    if dim not in competitive.DIMENSIONS_BY_KEY:
        raise ToolError(
            f"unknown dimension '{dim}'. Valid: {sorted(competitive.DIMENSIONS_BY_KEY)}"
        )
    url = (args.get("evidence_url") or "").strip()
    note = (args.get("evidence_note") or "").strip()
    if not url and not note:
        raise ToolDenied(
            "an observation needs evidence_url or evidence_note — unevidenced "
            "observations are rejected and would be ignored by the scorer anyway"
        )
    o = CompetitorObservation(
        business_id=ctx.business.id,
        competitor_id=comp.id,
        dimension=dim,
        observation=str(args.get("observation", ""))[:4000],
        rating=float(args["rating"]) if args.get("rating") is not None else None,
        evidence_url=url or None,
        evidence_note=note or None,
        evidence_kind=str(args.get("evidence_kind", "owner_input"))[:24],
        confidence=float(args.get("confidence", 0.6)),
        collected_by=ctx.slug,
    )
    ctx.db.add(o)
    ctx.db.flush()
    return {"observation_id": str(o.id), "competitor": comp.name, "dimension": dim}


@tool_impl("competitors.score")
async def _competitors_score(ctx: ToolContext, args: dict):
    return competitive.score_all(ctx.db, business_id=ctx.business.id, persist=True)


@tool_impl("weakness.create")
async def _weakness_create(ctx: ToolContext, args: dict):
    required = ["title", "description", "recommended_solution", "expected_outcome", "verification_method"]
    missing = [r for r in required if not str(args.get(r, "")).strip()]
    if missing:
        raise ToolDenied(f"weakness is incomplete, missing: {missing}")
    if not args.get("evidence"):
        raise ToolDenied("a weakness needs evidence; record a data gap instead if you have none")
    owner = str(args.get("owner_agent_slug", "")) or None
    if owner and owner not in AGENTS_BY_SLUG:
        raise ToolError(f"unknown owner agent '{owner}'")
    w = Weakness(
        business_id=ctx.business.id,
        title=str(args["title"])[:300],
        dimension=args.get("dimension"),
        description=str(args["description"]),
        evidence=args.get("evidence") or [],
        competitor_comparison=args.get("competitor_comparison"),
        business_impact=args.get("business_impact"),
        impact_score=float(args.get("impact_score", 0)),
        effort_score=float(args.get("effort_score", 0)),
        recommended_solution=args["recommended_solution"],
        implementation_cost_qar=(
            float(args["implementation_cost_qar"]) if args.get("implementation_cost_qar") is not None else None
        ),
        owner_agent_slug=owner,
        priority=str(args.get("priority", "p2")),
        expected_outcome=args["expected_outcome"],
        verification_method=args["verification_method"],
        verification_metric=args.get("verification_metric"),
        status="identified",
    )
    ctx.db.add(w)
    ctx.db.flush()
    return {"weakness_id": str(w.id), "status": w.status, "priority": w.priority}


@tool_impl("experiment.record")
async def _experiment_record(ctx: ToolContext, args: dict):
    verdict = str(args.get("verdict", "pending"))
    if verdict not in {"pending", "success", "failure", "inconclusive"}:
        raise ToolError(f"invalid verdict '{verdict}'")
    if verdict != "pending" and not str(args.get("learning", "")).strip():
        raise ToolDenied("a closed experiment must record a learning")
    e = Experiment(
        business_id=ctx.business.id,
        weakness_id=uuid.UUID(args["weakness_id"]) if args.get("weakness_id") else None,
        hypothesis=str(args.get("hypothesis", ""))[:4000],
        action_taken=str(args.get("action_taken", ""))[:4000],
        metric_key=args.get("metric_key"),
        baseline=args.get("baseline") or {},
        result=args.get("result") or {},
        verdict=verdict,
        learning=args.get("learning"),
        started_at=datetime.now(timezone.utc) if verdict == "pending" else args.get("started_at"),
        ended_at=None if verdict == "pending" else datetime.now(timezone.utc),
    )
    ctx.db.add(e)
    ctx.db.flush()
    return {"experiment_id": str(e.id), "verdict": verdict}


# ---------------------------------------------------------------------------
# Work management
# ---------------------------------------------------------------------------
def _create_task(ctx: ToolContext, args: dict, *, requested_by: str) -> dict:
    slug = str(args.get("agent", "")) or None
    agent_row = None
    if slug:
        if slug not in AGENTS_BY_SLUG:
            raise ToolError(f"unknown agent '{slug}'")
        agent_row = ctx.db.scalars(
            select(Agent).where(Agent.business_id == ctx.business.id, Agent.slug == slug)
        ).first()
    t = Task(
        business_id=ctx.business.id,
        title=str(args.get("title", "Untitled task"))[:300],
        description=args.get("description") or args.get("question"),
        department_key=(agent_row.department_key if agent_row else args.get("department_key")),
        agent_id=agent_row.id if agent_row else None,
        requested_by=requested_by,
        priority=str(args.get("priority", "p2")),
        payload=args.get("payload") or {},
        status="queued",
        objective_id=uuid.UUID(args["objective_id"]) if args.get("objective_id") else None,
        workflow_run_id=(ctx.task.workflow_run_id if ctx.task else None),
        depends_on=args.get("depends_on") or [],
    )
    ctx.db.add(t)
    ctx.db.flush()
    events.emit(
        ctx.db, business_id=ctx.business.id, event_type="task.created",
        message=f"{requested_by} created task '{t.title}'"
                + (f" for {slug}" if slug else " (unassigned)"),
        agent_slug=requested_by, department_key=t.department_key, task_id=t.id,
        data={"priority": t.priority, "assigned_to": slug},
    )
    return {"task_id": str(t.id), "assigned_to": slug, "status": t.status}


@tool_impl("tasks.create")
async def _tasks_create(ctx: ToolContext, args: dict):
    return _create_task(ctx, args, requested_by=ctx.slug)


@tool_impl("tasks.delegate")
async def _tasks_delegate(ctx: ToolContext, args: dict):
    if not args.get("agent"):
        raise ToolError("delegation requires an 'agent' slug")
    return _create_task(ctx, args, requested_by=ctx.slug)


@tool_impl("tasks.update")
async def _tasks_update(ctx: ToolContext, args: dict):
    t = ctx.db.get(Task, uuid.UUID(args["task_id"]))
    if t is None or t.business_id != ctx.business.id:
        raise ToolError("task not found")
    allowed_status = {"queued", "running", "review", "completed", "failed", "paused", "cancelled", "blocked"}
    changed = {}
    if args.get("status"):
        if args["status"] not in allowed_status:
            raise ToolError(f"invalid status '{args['status']}'")
        t.status = args["status"]
        changed["status"] = t.status
    for f in ("progress", "review_notes", "priority"):
        if f in args:
            setattr(t, f, args[f])
            changed[f] = args[f]
    ctx.db.flush()
    return {"task_id": str(t.id), "changed": changed}


@tool_impl("report.write")
async def _report_write(ctx: ToolContext, args: dict):
    r = Report(
        business_id=ctx.business.id,
        kind=str(args.get("kind", "custom"))[:16],
        title=str(args.get("title", "Report"))[:300],
        summary=str(args.get("summary", ""))[:8000],
        body_md=str(args.get("body_md", "")),
        body_md_ar=args.get("body_md_ar"),
        data=args.get("data") or {},
        generated_by=ctx.slug,
        workflow_run_id=(ctx.task.workflow_run_id if ctx.task else None),
    )
    ctx.db.add(r)
    ctx.db.flush()
    return {"report_id": str(r.id), "kind": r.kind}


@tool_impl("approvals.request")
async def _approvals_request(ctx: ToolContext, args: dict):
    kind = str(args.get("kind", "other"))[:32]
    a = Approval(
        business_id=ctx.business.id,
        kind=kind,
        title=str(args.get("title", "Approval required"))[:300],
        summary=str(args.get("summary", args.get("reason", "")))[:8000],
        rationale=args.get("rationale"),
        risk=str(args.get("risk", "medium")),
        estimated_cost_qar=float(args.get("estimated_cost_qar", 0)),
        reversible=bool(args.get("reversible", True)),
        payload=args.get("payload") or {},
        requested_by=ctx.slug,
        task_id=ctx.task.id if ctx.task else None,
        status="pending",
    )
    ctx.db.add(a)
    ctx.db.flush()
    events.emit(
        ctx.db, business_id=ctx.business.id, event_type="approval.requested",
        message=f"{ctx.slug} requests approval: {a.title} ({float(a.estimated_cost_qar):.2f} QAR)",
        level="warn", agent_slug=ctx.slug, task_id=a.task_id,
        data={"approval_id": str(a.id), "kind": kind, "risk": a.risk},
    )
    return {"approval_id": str(a.id), "status": "pending", "kind": kind}


# ---------------------------------------------------------------------------
# Content (draft is free; generation and publishing are not)
# ---------------------------------------------------------------------------
@tool_impl("content.draft")
async def _content_draft(ctx: ToolContext, args: dict):
    from .content import create_draft

    return create_draft(ctx, args)


# ---------------------------------------------------------------------------
# Engineering
# ---------------------------------------------------------------------------
@tool_impl("integrations.read")
async def _integrations_read(ctx: ToolContext, args: dict):
    rows = ctx.db.scalars(
        select(Integration).where(Integration.business_id == ctx.business.id)
    ).all()
    return {
        "integrations": [
            {
                "provider": i.provider, "category": i.category, "status": i.status,
                "required_env": i.required_env, "capabilities": i.capabilities,
                "cost_model": i.cost_model, "docs_url": i.docs_url,
                "last_checked_at": i.last_checked_at.isoformat() if i.last_checked_at else None,
                "last_error": i.last_error,
            }
            for i in rows
        ],
        "note": "Secrets are never stored in the database, only the names of the "
                "environment variables each integration needs.",
    }


@tool_impl("security.scan")
async def _security_scan(ctx: ToolContext, args: dict):
    from .security_scan import run_scan

    return run_scan(ctx.db, ctx.business.id)


@tool_impl("tests.run")
async def _tests_run(ctx: ToolContext, args: dict):
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    try:
        proc = await asyncio.get_event_loop().run_in_executor(
            None,
            lambda: subprocess.run(
                [sys.executable, "-m", "pytest", "-q", "--no-header", "-x" if args.get("fail_fast") else "-q"],
                cwd=root, capture_output=True, text=True, timeout=300,
            ),
        )
    except subprocess.TimeoutExpired:
        return {"ran": False, "error": "test run exceeded 300s"}
    tail = (proc.stdout or "")[-4000:]
    return {
        "ran": True,
        "exit_code": proc.returncode,
        "passed": proc.returncode == 0,
        "output_tail": tail,
        "stderr_tail": (proc.stderr or "")[-1500:],
    }


@tool_impl("code.propose")
async def _code_propose(ctx: ToolContext, args: dict):
    """Records a proposed patch. It is never applied by an agent."""
    patch = str(args.get("patch", ""))
    if not patch.strip():
        raise ToolError("a code proposal needs a 'patch'")
    from ..memory.store import write_doc

    doc = await write_doc(
        ctx.db,
        business_id=ctx.business.id,
        kind="result",
        title=f"Proposed patch: {str(args.get('title', 'untitled'))[:200]}",
        body=f"Rationale:\n{args.get('rationale', '')}\n\nRisk:\n{args.get('risk', '')}\n\n"
             f"Rollback:\n{args.get('rollback', '')}\n\nPatch:\n```diff\n{patch[:40000]}\n```",
        source=f"agent:{ctx.slug}",
        data_quality="estimate",
        tags=["code-proposal", "needs-human-review"],
    )
    return {
        "proposal_id": str(doc.id),
        "applied": False,
        "note": "Recorded for human review. Agents cannot apply code or deploy.",
    }


# ---------------------------------------------------------------------------
# Gated: money / outbound. These fail closed.
# ---------------------------------------------------------------------------
GATED: dict[str, tuple[str, str, list[str]]] = {
    # tool -> (approval kind, provider label, required env vars)
    "content.generate_image": ("generation_credits", "image provider", ["HIGGSFIELD_API_KEY"]),
    "content.generate_video": ("generation_credits", "video provider", ["HIGGSFIELD_API_KEY"]),
    "content.publish": ("publish", "Meta Business", ["META_ACCESS_TOKEN", "META_PAGE_ID"]),
    "ads.manage": ("ads", "Meta Ads", ["META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID"]),
    "email.send": ("external_comms", "email provider", ["SMTP_URL"]),
    "pricing.change": ("price_change", "internal catalogue", []),
    "web.research": (None, "outbound HTTP", ["AIOS_ALLOW_WEB_RESEARCH"]),
}


def _gated_impl(name: str) -> Impl:
    async def impl(ctx: ToolContext, args: dict):
        kind, provider, env = GATED[name]
        if kind:
            if ctx.approval is None or ctx.approval.status != "approved" or ctx.approval.kind != kind:
                raise ApprovalRequired(
                    kind,
                    f"'{name}' needs an approved '{kind}' approval before it can run. "
                    f"Emit an approval_requests entry with the cost and stop.",
                )
        missing = [e for e in env if not os.environ.get(e)]
        if missing:
            raise NotConfigured(
                provider, missing,
                f"'{name}' is not configured: missing {', '.join(missing)}. "
                f"No simulated result is produced.",
            )
        if name == "pricing.change":
            return await _apply_price_change(ctx, args)
        if name == "web.research":
            from .web import fetch_public_page

            return await fetch_public_page(str(args.get("url", "")), reason=str(args.get("reason", "")))
        raise NotConfigured(
            provider, env,
            f"'{name}' has a credential but no client is implemented in this build. "
            f"See aios/docs/INTEGRATIONS.md for what remains to wire.",
        )

    return impl


async def _apply_price_change(ctx: ToolContext, args: dict):
    sku = str(args.get("sku") or "").strip()
    if not sku:
        raise ToolError("pricing.change needs a 'sku'")
    raw = args.get("new_price_qar", args.get("price_qar"))
    try:
        new_price = float(raw)
    except (TypeError, ValueError):
        raise ToolError(
            f"pricing.change needs a numeric 'new_price_qar', got {raw!r}"
        ) from None
    if new_price <= 0:
        raise ToolError("a price must be greater than zero")
    p = ctx.db.scalars(
        select(Product).where(Product.business_id == ctx.business.id, Product.sku == sku)
    ).first()
    if p is None:
        raise ToolError(f"unknown SKU '{sku}'")
    cost = float(p.cost_qar or 0)
    if cost and new_price < cost:
        raise ToolDenied(
            f"refused: {new_price:.2f} QAR is below landed cost {cost:.2f} QAR for {sku}"
        )
    before = float(p.price_qar or 0)
    p.price_qar = new_price
    audit(
        ctx.db, action="price.changed", business_id=ctx.business.id, actor_type="agent",
        actor_id=ctx.slug, entity="product", entity_id=str(p.id),
        before={"price_qar": before}, after={"price_qar": new_price},
    )
    ctx.db.flush()
    return {"sku": sku, "old_price_qar": before, "new_price_qar": new_price}


for _name in GATED:
    IMPL[_name] = _gated_impl(_name)


# ---------------------------------------------------------------------------
# Dispatcher
# ---------------------------------------------------------------------------
async def call_tool(ctx: ToolContext, name: str, args: dict | None = None) -> dict:
    args = args or {}
    started = datetime.now(timezone.utc)
    s = get_settings()

    def record(status: str, result: Any, error: str | None = None) -> dict:
        entry = {
            "tool": name,
            "args": json.loads(json.dumps(args, default=str))
            if args
            else {},
            "status": status,
            "error": error,
            "at": started.isoformat(),
            "ms": int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
        }
        ctx.calls.append(entry)
        return entry

    if s.emergency_stop:
        record("denied", None, "emergency stop engaged")
        raise ToolDenied("emergency stop is engaged; no tool may run")

    # Checked before the catalogue lookup on purpose: several of these names
    # are deliberately absent from TOOLS, and "unknown tool" must not shadow
    # the stronger refusal.
    if name in FORBIDDEN_FOR_AGENTS:
        record("denied", None, "forbidden tool")
        raise ToolDenied(f"'{name}' may never be held by an agent")
    spec = TOOLS.get(name)
    if spec is None:
        record("denied", None, "unknown tool")
        raise ToolError(f"unknown tool '{name}'")
    if ctx.agent_def is not None and name not in ctx.agent_def.tools:
        record("denied", None, "agent does not hold this tool")
        events.emit(
            ctx.db, business_id=ctx.business.id, event_type="security.tool_denied",
            message=f"{ctx.slug} attempted '{name}', which it does not hold",
            level="error", agent_slug=ctx.slug,
            data={"tool": name},
        )
        raise ToolDenied(f"agent '{ctx.slug}' does not hold tool '{name}'")

    impl = IMPL.get(name)
    if impl is None:
        record("denied", None, "not implemented")
        raise NotConfigured(name, [], f"'{name}' has no implementation in this build")

    if spec.risk == "money":
        est = float(args.get("estimated_cost_qar", 0) or 0)
        ok, reason = budget.check(ctx.db, ctx.business.id, est)
        if not ok:
            record("denied", None, f"budget: {reason}")
            raise ToolDenied(f"budget would be exceeded — {reason}")

    try:
        result = await impl(ctx, args)
    except ToolError as exc:
        record(exc.code, None, str(exc))
        raise
    except Exception as exc:  # pragma: no cover - defensive
        record("error", None, f"{type(exc).__name__}: {exc}")
        raise ToolError(f"{name} failed: {type(exc).__name__}: {exc}") from exc
    record("ok", result)
    return result if isinstance(result, dict) else {"result": result}
