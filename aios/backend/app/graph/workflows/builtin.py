"""The built-in workflows.

Every one of them is a graph over deterministic nodes. Agents are invoked from
inside nodes, so a workflow still does useful work (and still halts at the right
gates) when no AI provider is configured.

Cadences map to the spec:
  daily   — business health check, feedback, task prioritisation, performance summary
  weekly  — competitor analysis, marketing strategy, campaign performance, improvements
  monthly — financial analysis, growth strategy, agent evaluation, executive reporting
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select

from ... import events
from ...agents.runner import AgentUnavailable, run_task
from ...models import Agent, ContentAsset, Task, Weakness
from ...orchestrator import brain
from ...tools import competitive
from ...tools.analysis import metric_series
from ...tools.registry import ToolContext, call_tool
from ..engine import Graph, GraphContext, Node

MAX_AGENT_RUNS_PER_WORKFLOW = 3


# ---------------------------------------------------------------------------
# shared nodes
# ---------------------------------------------------------------------------
async def n_observe(state: dict, ctx: GraphContext) -> dict:
    a = brain.assess(ctx.db, ctx.business)
    return {
        "assessment": a,
        "flags": len(a["health"]["flags"]),
        "data_gaps": a["data_gaps"],
    }


async def n_prioritise(state: dict, ctx: GraphContext) -> dict:
    # Usable as a standalone node: assess first if an earlier node did not.
    assessment = state.get("assessment") or brain.assess(ctx.db, ctx.business)
    proposals = brain.plan(
        ctx.db, ctx.business, assessment, max_tasks=int(state.get("max_tasks", 5))
    )
    return {"assessment": assessment, "proposals": proposals, "proposal_count": len(proposals)}


async def n_dispatch(state: dict, ctx: GraphContext) -> dict:
    ids = brain.dispatch(ctx.db, ctx.business, state.get("proposals") or [])
    return {"dispatched_task_ids": ids, "dispatched": len(ids)}


async def n_execute(state: dict, ctx: GraphContext) -> dict:
    """Run the highest-priority queued tasks, bounded."""
    limit = int(state.get("execute_limit", MAX_AGENT_RUNS_PER_WORKFLOW))
    scope = state.get("implementation_task_ids") or state.get("dispatched_task_ids")
    q = select(Task).where(
        Task.business_id == ctx.business.id, Task.status == "queued", Task.agent_id.isnot(None)
    )
    if scope:
        # When this run created specific tasks, run those rather than whatever
        # else happens to be queued — a workflow should not quietly do work it
        # was not asked to do.
        q = q.where(Task.id.in_([uuid.UUID(i) for i in scope]))
    rows = ctx.db.scalars(q.order_by(Task.priority, Task.created_at).limit(limit)).all()
    results = []
    for t in rows:
        try:
            r = await run_task(ctx.db, business=ctx.business, task=t, actor=ctx.actor)
            results.append({"task_id": str(t.id), "status": r["status"],
                            "cost_qar": r.get("cost_qar"), "simulated": r.get("simulated")})
        except AgentUnavailable as exc:
            results.append({"task_id": str(t.id), "status": "skipped", "reason": str(exc)})
        if ctx.cost_cap_qar and ctx.cost_so_far() > ctx.cost_cap_qar:
            results.append({"halted": "cost cap reached inside execute node"})
            break
    return {"executed": results, "executed_count": len([r for r in results if r.get("status") == "review"
                                                        or r.get("status") == "awaiting_approval"])}


async def n_review(state: dict, ctx: GraphContext) -> dict:
    return {"reviews": brain.review_pending(ctx.db, ctx.business, limit=20)}


async def n_conflicts(state: dict, ctx: GraphContext) -> dict:
    cf = brain.detect_conflicts(ctx.db, ctx.business)
    if cf:
        events.emit(
            ctx.db, business_id=ctx.business.id, event_type="brain.conflict",
            message=f"{len(cf)} cross-department conflict(s) need a decision",
            level="warn", agent_slug="ceo-brain", data={"conflicts": cf},
        )
        ctx.db.commit()
    return {"conflicts": cf}


async def n_verify(state: dict, ctx: GraphContext) -> dict:
    return {"verdicts": brain.verify_improvements(ctx.db, ctx.business)}


def _report(kind: str):
    async def node(state: dict, ctx: GraphContext) -> dict:
        r = brain.executive_report(ctx.db, ctx.business, kind=kind)
        return {"report_id": r["report_id"], "report_summary": r["summary"]}

    return node


# ---------------------------------------------------------------------------
# 1. Daily business health check
# ---------------------------------------------------------------------------
def daily_health_check() -> Graph:
    g = Graph(
        key="daily_health_check",
        name="Daily business health check",
        entry="observe",
        description=(
            "Observe the business from its own data, flag what moved, re-prioritise the "
            "queue, run the top tasks, review their output and publish the daily report."
        ),
    )
    g.add(Node("observe", n_observe, next="prioritise", label="Observe (metrics, stock, margin)"))
    g.add(Node("prioritise", n_prioritise, next="dispatch", label="Prioritise against objectives"))
    g.add(Node("dispatch", n_dispatch, next="execute", label="Assign to named agents"))
    g.add(Node("execute", n_execute, next="review", label="Run the top queued tasks", retries=1))
    g.add(Node("review", n_review, next="conflicts", label="Review output quality"))
    g.add(Node("conflicts", n_conflicts, next="report", label="Detect cross-department conflicts"))
    g.add(Node("report", _report("daily"), next=None, label="Publish the daily report"))
    return g


# ---------------------------------------------------------------------------
# 2. Weekly competitor intelligence
# ---------------------------------------------------------------------------
async def n_score_competitors(state: dict, ctx: GraphContext) -> dict:
    scores = competitive.score_all(ctx.db, business_id=ctx.business.id, persist=True)
    ctx.db.commit()
    return {
        "scores": {
            "us": (scores["us"] or {}).get("total"),
            "us_coverage": (scores["us"] or {}).get("coverage"),
            "competitors": [
                {"name": c["name"], "total": c["total"], "coverage": c["coverage"],
                 "reliability": c["reliability"]}
                for c in scores["competitors"]
            ],
        },
        "_full_scores": scores,
    }


async def n_derive_weaknesses(state: dict, ctx: GraphContext) -> dict:
    scores = state.get("_full_scores") or competitive.score_all(
        ctx.db, business_id=ctx.business.id, persist=False
    )
    candidates = competitive.derive_weaknesses(scores)
    if not candidates:
        return {
            "weakness_candidates": [],
            "__halt__": (
                "No evidenced score gap could be computed. Collect dated, evidenced "
                "observations for both us and at least one competitor on the same dimension."
            ),
        }
    return {"weakness_candidates": candidates, "candidate_count": len(candidates)}


async def n_open_weaknesses(state: dict, ctx: GraphContext) -> dict:
    """Create weakness rows, skipping ones already open on the same dimension."""
    existing = {
        (w.dimension, w.title)
        for w in ctx.db.scalars(
            select(Weakness).where(
                Weakness.business_id == ctx.business.id,
                Weakness.status.in_(["identified", "approved", "in_progress"]),
            )
        ).all()
    }
    existing_dims = {d for d, _ in existing}
    tool_ctx = ToolContext(db=ctx.db, business=ctx.business, actor=ctx.actor)
    agent_def = None
    from ...agents.catalog import AGENTS_BY_SLUG

    agent_def = AGENTS_BY_SLUG["weakness-analyst"]
    tool_ctx.agent_def = agent_def
    tool_ctx.agent_row = ctx.db.scalars(
        select(Agent).where(Agent.business_id == ctx.business.id, Agent.slug == "weakness-analyst")
    ).first()

    created, skipped = [], []
    for c in state["weakness_candidates"]:
        if c["dimension"] in existing_dims:
            skipped.append({"dimension": c["dimension"], "reason": "already open"})
            continue
        try:
            res = await call_tool(tool_ctx, "weakness.create", c)
            created.append({"id": res["weakness_id"], "title": c["title"],
                            "priority": res["priority"], "dimension": c["dimension"]})
        except Exception as exc:
            skipped.append({"dimension": c["dimension"], "reason": str(exc)})
    ctx.db.commit()
    events.emit(
        ctx.db, business_id=ctx.business.id, event_type="weakness.opened",
        message=f"{len(created)} weakness(es) opened from the competitive scorecard",
        agent_slug="weakness-analyst",
        data={"created": created, "skipped": skipped},
    )
    ctx.db.commit()
    return {"weaknesses_created": created, "weaknesses_skipped": skipped}


def competitor_intelligence() -> Graph:
    g = Graph(
        key="competitor_intelligence",
        name="Weekly competitor intelligence",
        entry="score",
        description=(
            "Recompute the evidence-gated competitive scorecard, derive weaknesses from "
            "real score gaps with all ten required fields, and queue the fixes."
        ),
    )
    g.add(Node("score", n_score_competitors, next="derive", label="Score every competitor"))
    g.add(Node("derive", n_derive_weaknesses, next="open", label="Derive weaknesses from gaps"))
    g.add(Node("open", n_open_weaknesses, next="prioritise", label="Open weaknesses with evidence"))
    g.add(Node("prioritise", n_prioritise, next="dispatch", label="Prioritise the fixes"))
    g.add(Node("dispatch", n_dispatch, next="report", label="Assign to owning agents"))
    g.add(Node("report", _report("weekly"), next=None, label="Publish the weekly report"))
    return g


# ---------------------------------------------------------------------------
# 3. Continuous improvement loop
# ---------------------------------------------------------------------------
async def n_pick_weakness(state: dict, ctx: GraphContext) -> dict:
    w = ctx.db.scalars(
        select(Weakness)
        .where(Weakness.business_id == ctx.business.id, Weakness.status == "approved")
        .order_by(Weakness.impact_score.desc())
        .limit(1)
    ).first()
    if w is None:
        return {
            "__halt__": (
                "No weakness has been approved by the owner. The loop deliberately will not "
                "implement a change the owner has not approved."
            )
        }
    return {"weakness": {"id": str(w.id), "title": w.title,
                         "metric": w.verification_metric,
                         "solution": w.recommended_solution,
                         "owner_agent": w.owner_agent_slug}}


async def n_capture_baseline(state: dict, ctx: GraphContext) -> dict:
    """Baseline BEFORE the change — this ordering is the whole point."""
    w = state["weakness"]
    metric = w.get("metric")
    value = None
    quality = "unavailable"
    if metric:
        s = metric_series(ctx.db, ctx.business.id, metric, days=60)
        if s["latest"]:
            value = s["latest"]["value"]
            quality = s["latest"]["data_quality"]
    from ...agents.catalog import AGENTS_BY_SLUG

    tool_ctx = ToolContext(
        db=ctx.db, business=ctx.business, actor=ctx.actor,
        agent_def=AGENTS_BY_SLUG["business-improvement"],
        agent_row=ctx.db.scalars(
            select(Agent).where(Agent.business_id == ctx.business.id,
                                Agent.slug == "business-improvement")
        ).first(),
    )
    res = await call_tool(
        tool_ctx, "experiment.record",
        {
            "weakness_id": w["id"],
            "hypothesis": f"Implementing '{w['solution']}' will improve `{metric}`.",
            "action_taken": w["solution"] or "",
            "metric_key": metric,
            "baseline": {"value": value, "data_quality": quality,
                         "captured_at": datetime.now(timezone.utc).isoformat()},
            "verdict": "pending",
        },
    )
    row = ctx.db.get(Weakness, uuid.UUID(w["id"]))
    if row:
        row.status = "in_progress"
    ctx.db.commit()
    return {"experiment_id": res["experiment_id"],
            "baseline": {"metric": metric, "value": value, "data_quality": quality}}


async def n_queue_implementation(state: dict, ctx: GraphContext) -> dict:
    w = state["weakness"]
    proposals = [
        {
            "title": f"[implement] {w['title'][:150]}",
            "description": (
                f"Baseline captured: {state['baseline']}. Implement: {w['solution']}. "
                f"Report exactly what you changed, and nothing you did not."
            ),
            "agent": w.get("owner_agent") or "business-improvement",
            "priority": "p1",
            "score": 90,
            "source": "improvement_loop",
            "payload": {"weakness_id": w["id"], "experiment_id": state["experiment_id"]},
            "metric_key": state["baseline"]["metric"],
        }
    ]
    ids = brain.dispatch(ctx.db, ctx.business, proposals)
    return {"implementation_task_ids": ids}


def improvement_loop() -> Graph:
    g = Graph(
        key="improvement_loop",
        name="Continuous improvement loop",
        entry="pick",
        description=(
            "Observe → Analyse → Identify → Research → Recommend → Prioritise → Approve → "
            "Execute → Measure → Learn. Takes one owner-approved weakness, captures its "
            "baseline before anything changes, queues the work, then verifies the result."
        ),
    )
    g.add(Node("pick", n_pick_weakness, next="baseline", label="Pick the top approved weakness"))
    g.add(Node("baseline", n_capture_baseline, next="queue", label="Capture the baseline first"))
    g.add(Node("queue", n_queue_implementation, next="execute", label="Queue the implementation"))
    g.add(Node("execute", n_execute, next="verify", label="Run it", retries=1))
    g.add(Node("verify", n_verify, next="learn", label="Measure against the baseline"))
    g.add(Node("learn", n_review, next=None, label="Record the learning"))
    return g


# ---------------------------------------------------------------------------
# 4. Content factory
# ---------------------------------------------------------------------------
async def n_content_brief(state: dict, ctx: GraphContext) -> dict:
    from ...agents.catalog import AGENTS_BY_SLUG

    tool_ctx = ToolContext(
        db=ctx.db, business=ctx.business, actor=ctx.actor,
        agent_def=AGENTS_BY_SLUG["content-manager"],
        agent_row=ctx.db.scalars(
            select(Agent).where(Agent.business_id == ctx.business.id, Agent.slug == "content-manager")
        ).first(),
    )
    sku = state.get("product_sku")
    kind = state.get("kind", "reel")
    assets = []
    for locale in state.get("locales", ["en", "ar"]):
        res = await call_tool(
            tool_ctx, "content.draft",
            {
                "kind": kind,
                "title": f"{state.get('title', 'Campaign asset')} ({locale})",
                "locale": locale,
                "product_sku": sku,
                "brief": {
                    "angle": state.get("angle", "unset — the brief is incomplete"),
                    "audience": state.get("audience", "parents of 0-2y in Qatar"),
                    "channel": state.get("channel", "instagram"),
                    "kpi": state.get("kpi", "engagement_rate"),
                    "locale": locale,
                },
                "stage": "strategy",
            },
        )
        assets.append(res)
    ctx.db.commit()
    return {"assets": assets, "asset_count": len(assets)}


async def n_content_production(state: dict, ctx: GraphContext) -> dict:
    """Advance each asset through the free stages until it hits a paid gate."""
    from ...agents.catalog import AGENTS_BY_SLUG

    tool_ctx = ToolContext(
        db=ctx.db, business=ctx.business, actor=ctx.actor,
        agent_def=AGENTS_BY_SLUG["content-manager"],
        agent_row=ctx.db.scalars(
            select(Agent).where(Agent.business_id == ctx.business.id, Agent.slug == "content-manager")
        ).first(),
    )
    out = []
    for a in state["assets"]:
        asset = ctx.db.get(ContentAsset, uuid.UUID(a["asset_id"]))
        guard = 0
        res = a
        while asset and asset.status != "awaiting_approval" and guard < 8:
            guard += 1
            res = await call_tool(tool_ctx, "content.draft", {"asset_id": str(asset.id), "advance": True})
            if res["stage"] == res["next_stage"]:
                break
            asset = ctx.db.get(ContentAsset, uuid.UUID(a["asset_id"]))
        out.append(res)
    ctx.db.commit()
    gated = [r for r in out if r.get("gate")]
    return {
        "produced": out,
        "awaiting_approval": len(gated),
        "__halt__": (
            f"{len(gated)} asset(s) are at a paid gate (generation or publishing). "
            f"Nothing is generated or published until the owner approves."
        ) if gated else None,
    }


def content_factory() -> Graph:
    g = Graph(
        key="content_factory",
        name="AI content factory",
        entry="brief",
        description=(
            "Research → Creative strategy → Script → Storyboard → Generation → Quality "
            "review → Brand review → Owner approval → Publishing → Performance analysis. "
            "Stops at the generation and publishing gates by design."
        ),
    )
    g.add(Node("brief", n_content_brief, next="produce", label="Build the bilingual brief"))
    g.add(Node("produce", n_content_production, next=None, label="Advance to the first paid gate"))
    return g


# ---------------------------------------------------------------------------
# 5. Monthly executive review
# ---------------------------------------------------------------------------
async def n_agent_evaluation(state: dict, ctx: GraphContext) -> dict:
    rows = ctx.db.scalars(select(Agent).where(Agent.business_id == ctx.business.id)).all()
    evaluated = []
    for a in rows:
        runs = a.runs_total or 0
        if runs == 0:
            continue
        fail_rate = round(100 * (a.runs_failed or 0) / runs, 1)
        cost = float(a.cost_total_qar or 0)
        evaluated.append(
            {
                "slug": a.slug, "runs": runs, "fail_rate_pct": fail_rate,
                "cost_qar": round(cost, 4),
                "cost_per_run_qar": round(cost / runs, 5),
                "recommendation": (
                    "pause — failing more than it succeeds" if fail_rate > 50
                    else "review prompt — high failure rate" if fail_rate > 20
                    else "keep"
                ),
            }
        )
    evaluated.sort(key=lambda e: -e["fail_rate_pct"])
    to_pause = [e for e in evaluated if e["recommendation"].startswith("pause")]
    if to_pause:
        events.emit(
            ctx.db, business_id=ctx.business.id, event_type="agent.evaluation",
            message=f"{len(to_pause)} agent(s) recommended for pausing on failure rate",
            level="warn", agent_slug="performance-monitor", data={"agents": to_pause},
        )
        ctx.db.commit()
    return {"agent_evaluation": evaluated, "recommend_pause": [e["slug"] for e in to_pause]}


def monthly_review() -> Graph:
    g = Graph(
        key="monthly_review",
        name="Monthly executive review",
        entry="verify",
        description=(
            "Verify outstanding improvements, evaluate every agent on cost per accepted "
            "output, detect unresolved conflicts, and publish the monthly pack."
        ),
    )
    g.add(Node("verify", n_verify, next="agents", label="Verify improvements against baselines"))
    g.add(Node("agents", n_agent_evaluation, next="conflicts", label="Evaluate the workforce"))
    g.add(Node("conflicts", n_conflicts, next="report", label="Unresolved conflicts"))
    g.add(Node("report", _report("monthly"), next=None, label="Publish the monthly pack"))
    return g


# ---------------------------------------------------------------------------
GRAPHS = {
    g.key: g
    for g in [
        daily_health_check(),
        competitor_intelligence(),
        improvement_loop(),
        content_factory(),
        monthly_review(),
    ]
}

CADENCE = {
    "daily_health_check": ("daily", "15 5 * * *", 1, 5.0),
    "competitor_intelligence": ("weekly", "30 5 * * 0", 1, 8.0),
    "improvement_loop": ("weekly", "0 6 * * 2", 2, 8.0),
    "content_factory": ("manual", None, 4, 15.0),
    "monthly_review": ("monthly", "0 7 1 * *", 1, 12.0),
}
