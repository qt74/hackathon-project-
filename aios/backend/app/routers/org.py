"""Business configuration, the organisation map, and agent management."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..agents.catalog import AGENTS_BY_SLUG, DEPARTMENTS
from ..deps import Biz, Db, Me
from ..models import Agent, AgentRun, Department, Task
from ..security import audit, require_role

router = APIRouter(tags=["organisation"])


class BusinessIn(BaseModel):
    name: str | None = None
    name_ar: str | None = None
    industry: str | None = None
    market: str | None = None
    currency: str | None = None
    locales: list[str] | None = None
    timezone: str | None = None
    brand: dict | None = None
    profile: dict | None = None


class AgentPatch(BaseModel):
    enabled: bool | None = None
    status: str | None = Field(default=None, description="idle | paused | disabled")
    model_pref: str | None = None
    temperature: float | None = Field(default=None, ge=0, le=1)


def _agent_card(a: Agent, *, full: bool = False) -> dict:
    d = {
        "id": str(a.id), "slug": a.slug, "name": a.name, "name_ar": a.name_ar,
        "department_key": a.department_key, "role_title": a.role_title,
        "seniority": a.seniority, "reports_to": a.reports_to, "status": a.status,
        "enabled": a.enabled, "current_task_id": str(a.current_task_id) if a.current_task_id else None,
        "runs_total": a.runs_total, "runs_failed": a.runs_failed,
        "success_rate_pct": (
            round(100 * (a.runs_total - a.runs_failed) / a.runs_total, 1) if a.runs_total else None
        ),
        "tokens_total": a.tokens_total, "cost_total_qar": float(a.cost_total_qar or 0),
        "cost_per_run_qar": (
            round(float(a.cost_total_qar or 0) / a.runs_total, 5) if a.runs_total else None
        ),
        "last_run_at": a.last_run_at.isoformat() if a.last_run_at else None,
        "kpis": a.kpis, "tools": a.tools,
    }
    if full:
        d.update(
            {
                "system_prompt": a.system_prompt,
                "responsibilities": a.responsibilities,
                "permissions": a.permissions,
                "memory_scopes": a.memory_scopes,
                "input_schema": a.input_schema,
                "output_schema": a.output_schema,
                "escalation": a.escalation,
                "model_pref": a.model_pref,
                "temperature": float(a.temperature or 0),
                "max_retries": a.max_retries,
            }
        )
    return d


@router.get("/business")
def get_business(biz: Biz):
    return {
        "id": str(biz.id), "slug": biz.slug, "name": biz.name, "name_ar": biz.name_ar,
        "industry": biz.industry, "market": biz.market, "currency": biz.currency,
        "locales": biz.locales, "timezone": biz.timezone, "brand": biz.brand,
        "profile": biz.profile, "created_at": biz.created_at.isoformat(),
    }


@router.patch("/business")
def patch_business(body: BusinessIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("admin")(me)
    before = {"name": biz.name, "currency": biz.currency, "locales": biz.locales}
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(biz, k, v)
    audit(db, action="business.updated", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="business", entity_id=str(biz.id), before=before,
          after=body.model_dump(exclude_none=True), request=request)
    db.commit()
    return get_business(biz)


@router.get("/org")
def org_map(db: Db, biz: Biz):
    """Everything the interactive organisation map needs in one call."""
    depts = db.scalars(
        select(Department).where(Department.business_id == biz.id).order_by(Department.sort_order)
    ).all()
    agents = db.scalars(
        select(Agent).where(Agent.business_id == biz.id).order_by(Agent.department_key, Agent.seniority)
    ).all()
    by_dept: dict[str, list[dict]] = {d.key: [] for d in depts}
    for a in agents:
        by_dept.setdefault(a.department_key, []).append(_agent_card(a))
    busy = [a for a in agents if a.status == "working"]
    return {
        "brain": {
            "slug": "ceo-brain",
            "label": "The Brain",
            "label_ar": "العقل المركزي",
            "status": next((a.status for a in agents if a.slug == "ceo-brain"), "idle"),
            "active_agents": len(busy),
        },
        "departments": [
            {
                "key": d.key, "name": d.name, "name_ar": d.name_ar, "mandate": d.mandate,
                "mandate_ar": d.mandate_ar, "colour": d.colour, "sort_order": d.sort_order,
                "headcount": len(by_dept.get(d.key, [])),
                "working": sum(1 for a in by_dept.get(d.key, []) if a["status"] == "working"),
                "cost_total_qar": round(
                    sum(a["cost_total_qar"] for a in by_dept.get(d.key, [])), 4
                ),
                "agents": by_dept.get(d.key, []),
            }
            for d in depts
        ],
        "totals": {
            "departments": len(depts),
            "agents": len(agents),
            "enabled": sum(1 for a in agents if a.enabled),
            "working": len(busy),
            "catalogue_headcount": len(AGENTS_BY_SLUG),
        },
    }


@router.get("/agents")
def list_agents(
    db: Db,
    biz: Biz,
    department: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None),
):
    stmt = select(Agent).where(Agent.business_id == biz.id)
    if department:
        stmt = stmt.where(Agent.department_key == department)
    if status_filter:
        stmt = stmt.where(Agent.status == status_filter)
    rows = db.scalars(stmt.order_by(Agent.department_key, Agent.slug)).all()
    if q:
        needle = q.lower()
        rows = [r for r in rows if needle in r.name.lower() or needle in r.slug
                or needle in (r.role_title or "").lower()]
    return {"agents": [_agent_card(a) for a in rows], "count": len(rows)}


@router.get("/agents/{slug}")
def get_agent(slug: str, db: Db, biz: Biz):
    a = db.scalars(select(Agent).where(Agent.business_id == biz.id, Agent.slug == slug)).first()
    if a is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "agent not found")
    runs = db.scalars(
        select(AgentRun)
        .where(AgentRun.business_id == biz.id, AgentRun.agent_id == a.id)
        .order_by(AgentRun.created_at.desc())
        .limit(20)
    ).all()
    tasks = db.scalars(
        select(Task).where(Task.business_id == biz.id, Task.agent_id == a.id)
        .order_by(Task.created_at.desc()).limit(20)
    ).all()
    return {
        **_agent_card(a, full=True),
        "recent_runs": [
            {
                "id": str(r.id), "status": r.status, "created_at": r.created_at.isoformat(),
                "provider": r.provider, "model": r.model, "tokens_in": r.tokens_in,
                "tokens_out": r.tokens_out, "cost_qar": float(r.cost_qar or 0),
                "latency_ms": r.latency_ms, "error": r.error,
                "summary": ((r.output or {}).get("summary") or "")[:400],
                "simulated": (r.output or {}).get("simulated", False),
                "retrieved": r.retrieved, "tool_calls": r.tool_calls,
                "envelope_problems": (r.output or {}).get("envelope_problems") or [],
            }
            for r in runs
        ],
        "recent_tasks": [
            {"id": str(t.id), "title": t.title, "status": t.status, "priority": t.priority,
             "created_at": t.created_at.isoformat(),
             "cost_actual_qar": float(t.cost_actual_qar or 0)}
            for t in tasks
        ],
    }


@router.patch("/agents/{slug}")
def patch_agent(slug: str, body: AgentPatch, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    a = db.scalars(select(Agent).where(Agent.business_id == biz.id, Agent.slug == slug)).first()
    if a is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "agent not found")
    before = {"enabled": a.enabled, "status": a.status, "temperature": float(a.temperature or 0)}
    data = body.model_dump(exclude_none=True)
    if "status" in data and data["status"] not in ("idle", "paused", "disabled"):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "status may only be set to idle, paused or disabled from here",
        )
    for k, v in data.items():
        setattr(a, k, v)
    if data.get("enabled") is False:
        a.status = "disabled"
    if data.get("enabled") is True and a.status == "disabled":
        a.status = "idle"
    audit(db, action="agent.updated", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="agent", entity_id=a.slug, before=before, after=data, request=request)
    db.commit()
    return _agent_card(a, full=True)


@router.get("/catalogue/agents")
def agent_catalogue():
    """The source-of-truth definition, independent of any business."""
    return {
        "departments": [
            {"key": d.key, "name": d.name, "name_ar": d.name_ar, "mandate": d.mandate,
             "colour": d.colour}
            for d in DEPARTMENTS
        ],
        "agents": [
            {
                "slug": a.slug, "name": a.name, "name_ar": a.name_ar, "department": a.department,
                "role_title": a.role_title, "seniority": a.seniority, "reports_to": a.reports_to,
                "responsibilities": a.responsibilities, "tools": a.tools,
                "permissions": a.permissions, "kpis": a.kpis,
                "escalate_when": a.escalate_when, "model_tier": a.model_tier,
            }
            for a in AGENTS_BY_SLUG.values()
        ],
        "count": len(AGENTS_BY_SLUG),
    }
