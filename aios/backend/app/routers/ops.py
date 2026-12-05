"""Workflows, reports, live activity, audit log and system control."""
from __future__ import annotations

import asyncio
import uuid

from fastapi import APIRouter, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import or_, select

from .. import budget, events
from ..agents.catalog import AGENTS
from ..config import get_settings
from ..db import db_health, has_pgvector
from ..deps import Biz, Db, Me
from ..graph.runner import WorkflowBlocked, run_workflow, workflow_catalog
from ..integrations_catalog import CATALOG, status_for
from ..llm.pricing import pricing_table
from ..llm.registry import provider_status
from ..memory.embeddings import embedding_backend
from ..models import AuditLog, Integration, Report, Workflow, WorkflowRun
from ..orchestrator import brain
from ..security import audit, require_role
from ..tools.analysis import improvement_funnel
from ..tools.security_scan import run_scan
from ..agents.tools_spec import TOOLS, unimplemented

router = APIRouter(tags=["operations"])


class WorkflowPatch(BaseModel):
    enabled: bool | None = None
    cost_cap_qar: float | None = Field(default=None, ge=0)
    max_runs_per_day: int | None = Field(default=None, ge=1, le=48)
    schedule_cron: str | None = None


class RunIn(BaseModel):
    state: dict = Field(default_factory=dict)
    force: bool = False


# ----------------------------------------------------------- workflows
@router.get("/workflows")
def list_workflows(db: Db, biz: Biz):
    rows = db.scalars(select(Workflow).where(Workflow.business_id == biz.id)).all()
    runs = db.scalars(
        select(WorkflowRun).where(WorkflowRun.business_id == biz.id)
        .order_by(WorkflowRun.created_at.desc()).limit(50)
    ).all()
    s = get_settings()
    return {
        "scheduler_enabled": s.scheduler_enabled,
        "emergency_stop": s.emergency_stop,
        "workflows": [
            {
                "id": str(w.id), "key": w.key, "name": w.name, "description": w.description,
                "cadence": w.cadence, "schedule_cron": w.schedule_cron, "enabled": w.enabled,
                "builtin": w.builtin, "definition": w.definition,
                "max_runs_per_day": w.max_runs_per_day, "runs_today": w.runs_today,
                "cost_cap_qar": float(w.cost_cap_qar or 0), "retry_policy": w.retry_policy,
                "notify": w.notify,
                "last_run_at": w.last_run_at.isoformat() if w.last_run_at else None,
            }
            for w in rows
        ],
        "recent_runs": [
            {
                "id": str(r.id), "workflow_id": str(r.workflow_id), "status": r.status,
                "trigger": r.trigger, "triggered_by": r.triggered_by,
                "cost_qar": float(r.cost_qar or 0), "error": r.error,
                "steps": len(r.node_log or []), "node_log": r.node_log,
                "created_at": r.created_at.isoformat(),
                "finished_at": r.finished_at.isoformat() if r.finished_at else None,
            }
            for r in runs
        ],
        "catalogue": workflow_catalog(),
    }


@router.get("/workflows/runs/{run_id}")
def workflow_run(run_id: str, db: Db, biz: Biz):
    r = db.get(WorkflowRun, uuid.UUID(run_id))
    if r is None or r.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "run not found")
    return {
        "id": str(r.id), "status": r.status, "trigger": r.trigger,
        "triggered_by": r.triggered_by, "error": r.error, "state": r.state,
        "node_log": r.node_log, "cost_qar": float(r.cost_qar or 0),
        "created_at": r.created_at.isoformat(),
        "finished_at": r.finished_at.isoformat() if r.finished_at else None,
    }


@router.patch("/workflows/{key}")
def patch_workflow(key: str, body: WorkflowPatch, request: Request, db: Db, biz: Biz, me: Me):
    require_role("owner")(me)
    w = db.scalars(
        select(Workflow).where(Workflow.business_id == biz.id, Workflow.key == key)
    ).first()
    if w is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "workflow not found")
    before = {"enabled": w.enabled, "cost_cap_qar": float(w.cost_cap_qar or 0),
              "max_runs_per_day": w.max_runs_per_day}
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(w, k, v)
    audit(db, action="workflow.updated", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="workflow", entity_id=key, before=before,
          after=body.model_dump(exclude_none=True), request=request)
    db.commit()
    return {"key": w.key, "enabled": w.enabled, "cost_cap_qar": float(w.cost_cap_qar or 0),
            "max_runs_per_day": w.max_runs_per_day}


@router.post("/workflows/{key}/run")
async def run_wf(key: str, body: RunIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    audit(db, action="workflow.run", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="workflow", entity_id=key, after={"force": body.force, "state": body.state},
          request=request)
    db.commit()
    try:
        return await run_workflow(
            db, business=biz, key=key, trigger="manual", actor=f"user:{me.email}",
            state=body.state, force=body.force,
        )
    except WorkflowBlocked as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc))


# ------------------------------------------------------------- reports
@router.get("/reports")
def list_reports(db: Db, biz: Biz, kind: str | None = None, limit: int = Query(default=30, le=200)):
    stmt = select(Report).where(Report.business_id == biz.id)
    if kind:
        stmt = stmt.where(Report.kind == kind)
    rows = db.scalars(stmt.order_by(Report.created_at.desc()).limit(limit)).all()
    return {
        "reports": [
            {
                "id": str(r.id), "kind": r.kind, "title": r.title, "summary": r.summary,
                "generated_by": r.generated_by, "created_at": r.created_at.isoformat(),
                "period_start": r.period_start.isoformat() if r.period_start else None,
                "period_end": r.period_end.isoformat() if r.period_end else None,
            }
            for r in rows
        ]
    }


@router.get("/reports/{report_id}")
def get_report(report_id: str, db: Db, biz: Biz):
    r = db.get(Report, uuid.UUID(report_id))
    if r is None or r.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "report not found")
    return {
        "id": str(r.id), "kind": r.kind, "title": r.title, "summary": r.summary,
        "body_md": r.body_md, "body_md_ar": r.body_md_ar, "data": r.data,
        "generated_by": r.generated_by, "created_at": r.created_at.isoformat(),
    }


@router.post("/reports/generate")
def generate_report(db: Db, biz: Biz, me: Me, kind: str = Query(default="daily")):
    require_role("analyst")(me)
    if kind not in ("daily", "weekly", "monthly", "custom"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "unknown report kind")
    return brain.executive_report(db, biz, kind=kind)


# ------------------------------------------------------------ activity
@router.get("/activity")
def activity(
    db: Db, biz: Biz, limit: int = Query(default=80, le=300),
    event_types: str | None = None, agent: str | None = None,
):
    return {
        "events": events.recent(
            db, biz.id, limit=limit,
            event_types=event_types.split(",") if event_types else None, agent_slug=agent,
        ),
        "subscribers": events.subscriber_count(),
    }


@router.get("/activity/stream")
async def activity_stream(biz: Biz):
    """Server-sent events. One connection per dashboard."""
    q = await events.subscribe()

    async def gen():
        try:
            yield events.sse({"event_type": "stream.open", "message": "connected",
                              "business_id": str(biz.id)})
            while True:
                try:
                    payload = await asyncio.wait_for(q.get(), timeout=20.0)
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
                    continue
                if payload.get("business_id") == str(biz.id):
                    yield events.sse(payload)
        finally:
            await events.unsubscribe(q)

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no",
                 "Connection": "keep-alive"},
    )


# --------------------------------------------------------------- audit
@router.get("/audit")
def audit_log(
    db: Db, biz: Biz, me: Me, limit: int = Query(default=100, le=500), action: str | None = None
):
    require_role("admin")(me)
    # Account-level entries (a failed login, for instance) are recorded before
    # a business is known, so they carry a NULL business_id. They belong on the
    # audit page too, or a password-guessing attempt would be invisible.
    stmt = select(AuditLog).where(
        or_(AuditLog.business_id == biz.id, AuditLog.business_id.is_(None))
    )
    if action:
        stmt = stmt.where(AuditLog.action.like(f"{action}%"))
    rows = db.scalars(stmt.order_by(AuditLog.created_at.desc()).limit(limit)).all()
    return {
        "entries": [
            {
                "id": str(r.id), "created_at": r.created_at.isoformat(),
                "actor_type": r.actor_type, "actor_id": r.actor_id, "action": r.action,
                "entity": r.entity, "entity_id": r.entity_id, "before": r.before,
                "after": r.after, "ip": r.ip,
            }
            for r in rows
        ]
    }


# -------------------------------------------------------------- system
@router.get("/integrations")
def integrations(db: Db, biz: Biz):
    rows = db.scalars(select(Integration).where(Integration.business_id == biz.id)).all()
    live: list[dict] = []
    for entry in CATALOG:
        st, missing = status_for(entry)
        row = next((r for r in rows if r.provider == entry["provider"]), None)
        if row:
            row.status = st
            row.config = {**(row.config or {}), "missing_env": missing}
        live.append(
            {
                "provider": entry["provider"], "category": entry["category"], "status": st,
                "required_env": entry["required_env"], "missing_env": missing,
                "capabilities": entry["capabilities"], "cost_model": entry["cost_model"],
                "docs_url": entry["docs_url"], "blocked_without": entry["blocked_without"],
            }
        )
    db.commit()
    return {
        "integrations": live,
        "configured": [i["provider"] for i in live if i["status"] == "configured"],
        "note": "Secrets live only in the environment. 'configured' means the variables are "
                "present; it does not claim a successful call has been made.",
    }


@router.get("/system/status")
def system_status(db: Db, biz: Biz):
    s = get_settings()
    return {
        "app": s.app_name, "env": s.env, "currency": s.currency,
        "database": db_health(),
        "pgvector": has_pgvector(),
        "embeddings": embedding_backend(),
        "providers": provider_status(),
        "configured_providers": s.configured_providers(),
        "scheduler_enabled": s.scheduler_enabled,
        "emergency_stop": s.emergency_stop,
        "budget": budget.position(db, biz.id),
        "agents_in_catalogue": len(AGENTS),
        "tools_registered": len(TOOLS),
        "tools_needing_credentials": unimplemented(),
        "improvement": improvement_funnel(db, biz.id),
        "config_problems": s.validate_runtime(),
        "honesty_note": (
            "With no AI provider key the agents run on the offline deterministic engine: "
            "the analysis tools still compute real results from your data, and every run is "
            "marked as having produced no generated analysis."
        ),
    }


@router.get("/system/security-scan")
def security_scan(db: Db, biz: Biz, me: Me):
    require_role("admin")(me)
    return run_scan(db, biz.id)


@router.get("/system/pricing")
def pricing(db: Db, biz: Biz):
    return {"rates": pricing_table(), "currency": "QAR",
            "note": "verified=false means a placeholder rate; set real rates from your "
                    "provider's billing page."}


@router.post("/system/emergency-stop")
def emergency_stop(request: Request, db: Db, biz: Biz, me: Me, engage: bool = Query(default=True)):
    """Engage or release the emergency stop for this process.

    This is a runtime switch: it takes effect immediately for every agent and
    workflow. It is deliberately not persisted to the database, so a restart
    returns to the configured state and a stuck flag cannot outlive a redeploy.
    Set EMERGENCY_STOP=true in the environment for a durable stop.
    """
    require_role("owner")(me)
    s = get_settings()
    s.emergency_stop = engage
    audit(db, action="system.emergency_stop", business_id=biz.id, actor_type="user",
          actor_id=me.email, after={"engaged": engage}, request=request)
    events.emit(db, business_id=biz.id, event_type="system.emergency_stop",
                message=f"{me.email} {'engaged' if engage else 'released'} the emergency stop",
                level="error" if engage else "info")
    db.commit()
    return {"emergency_stop": s.emergency_stop,
            "note": "Runtime only — set EMERGENCY_STOP=true in the environment for a stop "
                    "that survives a restart."}


@router.post("/system/scheduler")
def scheduler(request: Request, db: Db, biz: Biz, me: Me, enabled: bool = Query(default=False)):
    require_role("owner")(me)
    s = get_settings()
    s.scheduler_enabled = enabled
    audit(db, action="system.scheduler", business_id=biz.id, actor_type="user", actor_id=me.email,
          after={"enabled": enabled}, request=request)
    db.commit()
    return {"scheduler_enabled": s.scheduler_enabled,
            "note": "Scheduled workflows only run when this is on AND the individual "
                    "workflow is enabled."}


@router.post("/system/resync")
async def resync(request: Request, db: Db, biz: Biz, me: Me):
    """Re-sync agents, workflows and integrations from the code catalogue."""
    require_role("admin")(me)
    from ..agents import loader
    from ..graph.runner import sync_workflows
    from ..seed import sync_integrations

    out = {**loader.sync(db, biz.id), **sync_workflows(db, biz.id),
           **sync_integrations(db, biz.id)}
    audit(db, action="system.resync", business_id=biz.id, actor_type="user", actor_id=me.email,
          after=out, request=request)
    db.commit()
    return out
