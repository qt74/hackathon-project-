"""Tasks, objectives and approvals — the Brain's work surface."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import events
from ..agents.catalog import AGENTS_BY_SLUG
from ..agents.runner import AgentUnavailable, estimate_cost, run_task
from ..config import get_settings
from ..deps import Biz, Db, Me
from ..models import Agent, AgentRun, Approval, ContentAsset, Objective, Task
from ..orchestrator import brain
from ..security import audit, require_role

router = APIRouter(tags=["work"])


class TaskIn(BaseModel):
    title: str = Field(min_length=3, max_length=300)
    description: str | None = None
    agent: str | None = Field(default=None, description="agent slug")
    priority: str = Field(default="p2", pattern="^p[0-3]$")
    payload: dict = Field(default_factory=dict)
    objective_id: str | None = None
    run_now: bool = False


class TaskPatch(BaseModel):
    status: str | None = None
    priority: str | None = Field(default=None, pattern="^p[0-3]$")
    review_notes: str | None = None
    agent: str | None = None


class ObjectiveIn(BaseModel):
    title: str = Field(min_length=3, max_length=300)
    description: str | None = None
    metric_key: str | None = None
    baseline_value: float | None = None
    target_value: float | None = None
    unit: str | None = None
    horizon: str = "quarter"
    owner_department: str | None = None
    priority: str = Field(default="p2", pattern="^p[0-3]$")


class DecisionIn(BaseModel):
    note: str | None = Field(default=None, max_length=2000)


def _task(t: Task, db=None) -> dict:
    agent_slug = None
    if db and t.agent_id:
        a = db.get(Agent, t.agent_id)
        agent_slug = a.slug if a else None
    return {
        "id": str(t.id), "title": t.title, "description": t.description,
        "status": t.status, "priority": t.priority, "progress": t.progress,
        "department_key": t.department_key, "agent_slug": agent_slug,
        "requested_by": t.requested_by, "payload": t.payload,
        "result": t.result, "review_notes": t.review_notes, "error": t.error,
        "attempts": t.attempts,
        "cost_estimate_qar": float(t.cost_estimate_qar or 0),
        "cost_actual_qar": float(t.cost_actual_qar or 0),
        "approval_id": str(t.approval_id) if t.approval_id else None,
        "objective_id": str(t.objective_id) if t.objective_id else None,
        "workflow_run_id": str(t.workflow_run_id) if t.workflow_run_id else None,
        "created_at": t.created_at.isoformat(),
        "started_at": t.started_at.isoformat() if t.started_at else None,
        "finished_at": t.finished_at.isoformat() if t.finished_at else None,
    }


# ---------------------------------------------------------------- tasks
@router.get("/tasks")
def list_tasks(
    db: Db, biz: Biz,
    status_filter: str | None = Query(default=None, alias="status"),
    agent: str | None = None,
    department: str | None = None,
    limit: int = Query(default=100, le=500),
):
    stmt = select(Task).where(Task.business_id == biz.id)
    if status_filter:
        stmt = stmt.where(Task.status.in_(status_filter.split(",")))
    if department:
        stmt = stmt.where(Task.department_key == department)
    if agent:
        a = db.scalars(select(Agent).where(Agent.business_id == biz.id, Agent.slug == agent)).first()
        if a is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "agent not found")
        stmt = stmt.where(Task.agent_id == a.id)
    rows = db.scalars(stmt.order_by(Task.priority, Task.created_at.desc()).limit(limit)).all()
    counts: dict[str, int] = {}
    for t in db.scalars(select(Task).where(Task.business_id == biz.id)).all():
        counts[t.status] = counts.get(t.status, 0) + 1
    return {"tasks": [_task(t, db) for t in rows], "count": len(rows), "counts_by_status": counts}


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
async def create_task(body: TaskIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    agent_row = None
    if body.agent:
        if body.agent not in AGENTS_BY_SLUG:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"unknown agent '{body.agent}'")
        agent_row = db.scalars(
            select(Agent).where(Agent.business_id == biz.id, Agent.slug == body.agent)
        ).first()
    t = Task(
        business_id=biz.id, title=body.title, description=body.description,
        department_key=agent_row.department_key if agent_row else None,
        agent_id=agent_row.id if agent_row else None, requested_by=f"user:{me.email}",
        priority=body.priority, payload=body.payload, status="queued",
        objective_id=uuid.UUID(body.objective_id) if body.objective_id else None,
    )
    db.add(t)
    audit(db, action="task.created", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="task", entity_id=str(t.id), after={"title": t.title, "agent": body.agent},
          request=request)
    events.emit(db, business_id=biz.id, event_type="task.created",
                message=f"{me.email} created '{t.title}'", task_id=t.id,
                agent_slug=body.agent, department_key=t.department_key)
    db.commit()
    if body.run_now and agent_row:
        return await run_task_now(str(t.id), request, db, biz, me)
    return _task(t, db)


@router.get("/tasks/{task_id}")
def get_task(task_id: str, db: Db, biz: Biz):
    t = db.get(Task, uuid.UUID(task_id))
    if t is None or t.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")
    runs = db.scalars(
        select(AgentRun).where(AgentRun.task_id == t.id).order_by(AgentRun.created_at)
    ).all()
    return {
        **_task(t, db),
        "runs": [
            {"id": str(r.id), "status": r.status, "attempt": r.attempt, "provider": r.provider,
             "model": r.model, "tokens_in": r.tokens_in, "tokens_out": r.tokens_out,
             "cost_qar": float(r.cost_qar or 0), "latency_ms": r.latency_ms, "error": r.error,
             "output": r.output, "tool_calls": r.tool_calls, "retrieved": r.retrieved,
             "created_at": r.created_at.isoformat()}
            for r in runs
        ],
    }


@router.post("/tasks/{task_id}/run")
async def run_task_now(task_id: str, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    t = db.get(Task, uuid.UUID(task_id))
    if t is None or t.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")
    if t.status in ("running",):
        raise HTTPException(status.HTTP_409_CONFLICT, "that task is already running")
    if t.agent_id is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "assign an agent before running the task")
    audit(db, action="task.run", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="task", entity_id=str(t.id), request=request)
    db.commit()
    try:
        res = await run_task(db, business=biz, task=t, actor=f"user:{me.email}")
    except AgentUnavailable as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc))
    return {"task": _task(t, db), "run": res}


@router.patch("/tasks/{task_id}")
def patch_task(task_id: str, body: TaskPatch, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    t = db.get(Task, uuid.UUID(task_id))
    if t is None or t.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")
    allowed = {"queued", "paused", "cancelled", "review", "completed", "blocked"}
    before = {"status": t.status, "priority": t.priority}
    data = body.model_dump(exclude_none=True)
    if "status" in data:
        if data["status"] not in allowed:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                f"status must be one of {sorted(allowed)}")
        t.status = data["status"]
    if "priority" in data:
        t.priority = data["priority"]
    if "review_notes" in data:
        t.review_notes = data["review_notes"]
    if "agent" in data:
        a = db.scalars(
            select(Agent).where(Agent.business_id == biz.id, Agent.slug == data["agent"])
        ).first()
        if a is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "unknown agent")
        t.agent_id, t.department_key = a.id, a.department_key
    audit(db, action="task.updated", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="task", entity_id=str(t.id), before=before, after=data, request=request)
    db.commit()
    return _task(t, db)


@router.get("/tasks/{task_id}/estimate")
def estimate(task_id: str, db: Db, biz: Biz):
    t = db.get(Task, uuid.UUID(task_id))
    if t is None or t.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")
    a = db.get(Agent, t.agent_id) if t.agent_id else None
    cost, estimated, model = estimate_cost(a.slug if a else "ceo-brain")
    return {
        "task_id": task_id, "estimated_cost_qar": cost, "rate_is_estimate": estimated,
        "model": model, "currency": biz.currency,
        "note": "Token counts are projected from a typical run; the ledger records actuals.",
    }


# ------------------------------------------------------------ objectives
@router.get("/objectives")
def list_objectives(db: Db, biz: Biz):
    a = brain.assess(db, biz)
    return {"objectives": a["objectives"]}


@router.post("/objectives", status_code=status.HTTP_201_CREATED)
def create_objective(body: ObjectiveIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("admin")(me)
    o = Objective(business_id=biz.id, **body.model_dump(), status="active")
    db.add(o)
    audit(db, action="objective.created", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="objective", entity_id=str(o.id), after=body.model_dump(), request=request)
    db.commit()
    return {"id": str(o.id), "title": o.title}


@router.delete("/objectives/{objective_id}")
def archive_objective(objective_id: str, request: Request, db: Db, biz: Biz, me: Me):
    require_role("admin")(me)
    o = db.get(Objective, uuid.UUID(objective_id))
    if o is None or o.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "objective not found")
    o.status = "archived"
    audit(db, action="objective.archived", business_id=biz.id, actor_type="user",
          actor_id=me.email, entity="objective", entity_id=str(o.id), request=request)
    db.commit()
    return {"id": str(o.id), "status": o.status}


# ------------------------------------------------------------- approvals
def _approval(a: Approval) -> dict:
    return {
        "id": str(a.id), "kind": a.kind, "title": a.title, "summary": a.summary,
        "rationale": a.rationale, "risk": a.risk, "reversible": a.reversible,
        "estimated_cost_qar": float(a.estimated_cost_qar or 0), "payload": a.payload,
        "requested_by": a.requested_by, "status": a.status,
        "task_id": str(a.task_id) if a.task_id else None,
        "decided_by": a.decided_by, "decision_note": a.decision_note,
        "decided_at": a.decided_at.isoformat() if a.decided_at else None,
        "created_at": a.created_at.isoformat(),
        "age_hours": round((datetime.now(timezone.utc) - a.created_at).total_seconds() / 3600, 1),
    }


@router.get("/approvals")
def list_approvals(db: Db, biz: Biz, status_filter: str = Query(default="pending", alias="status")):
    stmt = select(Approval).where(Approval.business_id == biz.id)
    if status_filter != "all":
        stmt = stmt.where(Approval.status.in_(status_filter.split(",")))
    rows = db.scalars(stmt.order_by(Approval.created_at.desc()).limit(200)).all()
    pending = [r for r in rows if r.status == "pending"]
    return {
        "approvals": [_approval(a) for a in rows],
        "pending_count": len(pending),
        "pending_cost_qar": round(sum(float(a.estimated_cost_qar or 0) for a in pending), 4),
        "policy": sorted(get_settings().approval_kinds),
    }


@router.post("/approvals/{approval_id}/approve")
def approve(approval_id: str, body: DecisionIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("owner")(me)
    return _decide(approval_id, "approved", body.note, request, db, biz, me)


@router.post("/approvals/{approval_id}/reject")
def reject(approval_id: str, body: DecisionIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("owner")(me)
    return _decide(approval_id, "rejected", body.note, request, db, biz, me)


def _decide(approval_id: str, decision: str, note: str | None, request, db, biz, me) -> dict:
    a = db.get(Approval, uuid.UUID(approval_id))
    if a is None or a.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "approval not found")
    if a.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"already {a.status}")
    a.status = decision
    a.decided_by = me.email
    a.decided_at = datetime.now(timezone.utc)
    a.decision_note = note

    # Unblock whatever was waiting on it.
    if a.task_id:
        t = db.get(Task, a.task_id)
        if t:
            t.status = "queued" if decision == "approved" else "cancelled"
    asset_id = (a.payload or {}).get("asset_id")
    if asset_id:
        asset = db.get(ContentAsset, uuid.UUID(asset_id))
        if asset:
            asset.status = "approved" if decision == "approved" else "rejected"
    audit(db, action=f"approval.{decision}", business_id=biz.id, actor_type="user",
          actor_id=me.email, entity="approval", entity_id=str(a.id),
          after={"decision": decision, "note": note, "kind": a.kind,
                 "estimated_cost_qar": float(a.estimated_cost_qar or 0)}, request=request)
    events.emit(db, business_id=biz.id, event_type=f"approval.{decision}",
                message=f"{me.email} {decision} '{a.title}'",
                level="info" if decision == "approved" else "warn",
                task_id=a.task_id, data={"approval_id": str(a.id), "kind": a.kind})
    db.commit()
    return _approval(a)


@router.post("/approvals/expire")
def expire_stale(db: Db, biz: Biz, me: Me, older_than_hours: int = Query(default=168, ge=1)):
    require_role("admin")(me)
    cutoff = datetime.now(timezone.utc) - timedelta(hours=older_than_hours)
    rows = db.scalars(
        select(Approval).where(
            Approval.business_id == biz.id, Approval.status == "pending",
            Approval.created_at < cutoff,
        )
    ).all()
    for a in rows:
        a.status = "expired"
    db.commit()
    return {"expired": len(rows), "older_than_hours": older_than_hours}


# ----------------------------------------------------------------- brain
@router.get("/brain/assessment")
def assessment(db: Db, biz: Biz):
    return brain.assess(db, biz)


@router.post("/brain/cycle")
def brain_cycle(db: Db, biz: Biz, me: Me, max_tasks: int = Query(default=5, ge=1, le=20)):
    """Assess, plan and dispatch — without running the agents."""
    require_role("operator")(me)
    a = brain.assess(db, biz)
    proposals = brain.plan(db, biz, a, max_tasks=max_tasks)
    ids = brain.dispatch(db, biz, proposals)
    return {"assessment_summary": {
        "flags": len(a["health"]["flags"]), "objectives": len(a["objectives"]),
        "data_gaps": len(a["data_gaps"])},
        "proposals": proposals, "dispatched_task_ids": ids}


@router.post("/brain/review")
def brain_review(db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    return {"reviews": brain.review_pending(db, biz)}


@router.get("/brain/conflicts")
def brain_conflicts(db: Db, biz: Biz, days: int = Query(default=7, ge=1, le=90)):
    return {"conflicts": brain.detect_conflicts(db, biz, days=days)}
