"""Workflow execution + the built-in workflow registry."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import budget
from ..config import get_settings
from ..models import Business, Workflow, WorkflowRun
from .engine import GraphContext
from .workflows.builtin import CADENCE, GRAPHS


class WorkflowBlocked(RuntimeError):
    pass


def sync_workflows(db: Session, business_id: uuid.UUID) -> dict:
    created = updated = 0
    for key, g in GRAPHS.items():
        cadence, cron, max_runs, cap = CADENCE[key]
        row = db.scalars(
            select(Workflow).where(Workflow.business_id == business_id, Workflow.key == key)
        ).first()
        fields = dict(
            name=g.name, description=g.description, cadence=cadence, schedule_cron=cron,
            builtin=True, definition=g.definition(), max_runs_per_day=max_runs,
            cost_cap_qar=cap,
            retry_policy={"node_retries": 1, "backoff": "linear"},
            notify={"on_failure": True, "on_approval_required": True},
        )
        if row is None:
            db.add(Workflow(business_id=business_id, key=key, enabled=False, **fields))
            created += 1
        else:
            for k, v in fields.items():
                setattr(row, k, v)
            updated += 1
    db.flush()
    return {"workflows_created": created, "workflows_updated": updated, "total": len(GRAPHS)}


async def run_workflow(
    db: Session,
    *,
    business: Business,
    key: str,
    trigger: str = "manual",
    actor: str = "owner",
    state: dict | None = None,
    force: bool = False,
) -> dict:
    s = get_settings()
    if s.emergency_stop:
        raise WorkflowBlocked("emergency stop is engaged")
    g = GRAPHS.get(key)
    if g is None:
        raise WorkflowBlocked(f"unknown workflow '{key}'")
    wf = db.scalars(
        select(Workflow).where(Workflow.business_id == business.id, Workflow.key == key)
    ).first()
    if wf is None:
        raise WorkflowBlocked(f"workflow '{key}' is not installed for this business")
    if trigger == "schedule":
        if not s.scheduler_enabled:
            raise WorkflowBlocked("the scheduler is switched off by the owner")
        if not wf.enabled:
            raise WorkflowBlocked(f"workflow '{key}' is not enabled")
    elif not wf.enabled and not force:
        raise WorkflowBlocked(
            f"workflow '{key}' is not enabled. The owner can still run it once with force=true."
        )

    # daily run cap
    today = datetime.now(timezone.utc).date()
    if wf.last_run_at and wf.last_run_at.date() != today:
        wf.runs_today = 0
    # The per-day cap protects automation from looping. An owner pressing "run
    # now" with force=true may exceed it; the run is still recorded and audited.
    if (wf.runs_today or 0) >= (wf.max_runs_per_day or 1) and not force:
        raise WorkflowBlocked(
            f"'{key}' has reached its {wf.max_runs_per_day} run(s) per day limit. "
            f"Run it manually with force=true to override."
        )

    pos = budget.position(db, business.id)
    if pos["daily_remaining"] <= 0 and pos["daily_hard_stop"]:
        raise WorkflowBlocked("the daily AI budget is exhausted")

    run = WorkflowRun(
        business_id=business.id, workflow_id=wf.id, status="running", trigger=trigger,
        triggered_by=actor, state=state or {},
    )
    db.add(run)
    db.commit()

    ctx = GraphContext(
        db=db, business=business, run=run, workflow=wf, actor=actor,
        cost_cap_qar=float(wf.cost_cap_qar or 0), spent_at_start=pos["daily_spent"],
    )
    return await g.run(ctx, state or {})


def workflow_catalog() -> list[dict]:
    out = []
    for key, g in GRAPHS.items():
        cadence, cron, max_runs, cap = CADENCE[key]
        out.append(
            {**g.definition(), "cadence": cadence, "schedule_cron": cron,
             "max_runs_per_day": max_runs, "cost_cap_qar": cap}
        )
    return out
