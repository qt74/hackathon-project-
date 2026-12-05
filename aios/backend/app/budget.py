"""Spend control.

Two guarantees this module provides, mechanically:

1. Nothing paid runs without a cost estimate that fits the remaining limit.
2. When a limit is reached, paid workflows are paused and the pause is recorded
   where the owner can see it.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .models import Budget, SpendLedger, Workflow


def _day_bounds(now: datetime) -> tuple[datetime, datetime]:
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    return start, start + timedelta(days=1)


def _month_bounds(now: datetime) -> tuple[datetime, datetime]:
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    nxt = (start + timedelta(days=32)).replace(day=1)
    return start, nxt


def get_budget(db: Session, business_id: uuid.UUID, scope: str) -> Budget:
    s = get_settings()
    now = datetime.now(timezone.utc)
    start, end = _day_bounds(now) if scope == "daily" else _month_bounds(now)
    row = db.scalars(
        select(Budget).where(
            Budget.business_id == business_id,
            Budget.scope == scope,
            Budget.period_start == start,
        )
    ).first()
    if row:
        return row
    # Carry forward the owner's configured limit from the previous period if
    # they changed it; otherwise use the configured default.
    prev = db.scalars(
        select(Budget)
        .where(Budget.business_id == business_id, Budget.scope == scope)
        .order_by(Budget.period_start.desc())
    ).first()
    limit = float(prev.limit_qar) if prev else (
        s.daily_spend_limit_qar if scope == "daily" else s.monthly_spend_limit_qar
    )
    row = Budget(
        business_id=business_id,
        scope=scope,
        period_start=start,
        period_end=end,
        limit_qar=limit,
        spent_qar=0,
        hard_stop=(prev.hard_stop if prev else s.hard_stop_on_budget),
    )
    db.add(row)
    db.flush()
    return row


def position(db: Session, business_id: uuid.UUID) -> dict:
    d = get_budget(db, business_id, "daily")
    m = get_budget(db, business_id, "monthly")
    return {
        "currency": get_settings().currency,
        "daily_limit": float(d.limit_qar),
        "daily_spent": float(d.spent_qar),
        "daily_remaining": round(float(d.limit_qar) - float(d.spent_qar), 4),
        "daily_hard_stop": d.hard_stop,
        "daily_paused": d.paused,
        "monthly_limit": float(m.limit_qar),
        "monthly_spent": float(m.spent_qar),
        "monthly_remaining": round(float(m.limit_qar) - float(m.spent_qar), 4),
        "monthly_hard_stop": m.hard_stop,
        "monthly_paused": m.paused,
        "period_day": d.period_start.date().isoformat(),
        "period_month": m.period_start.date().isoformat(),
    }


class BudgetExceeded(RuntimeError):
    def __init__(self, scope: str, needed: float, remaining: float):
        super().__init__(
            f"{scope} AI budget would be exceeded: need {needed:.4f} QAR, "
            f"{remaining:.4f} QAR remaining"
        )
        self.scope = scope
        self.needed = needed
        self.remaining = remaining


def check(db: Session, business_id: uuid.UUID, amount_qar: float) -> tuple[bool, str | None]:
    """Non-raising pre-flight check."""
    if amount_qar <= 0:
        return True, None
    p = position(db, business_id)
    if p["daily_hard_stop"] and amount_qar > p["daily_remaining"]:
        return False, f"daily limit: {p['daily_remaining']:.2f} QAR remaining, needs {amount_qar:.2f}"
    if p["monthly_hard_stop"] and amount_qar > p["monthly_remaining"]:
        return (
            False,
            f"monthly limit: {p['monthly_remaining']:.2f} QAR remaining, needs {amount_qar:.2f}",
        )
    return True, None


def require(db: Session, business_id: uuid.UUID, amount_qar: float) -> None:
    ok, reason = check(db, business_id, amount_qar)
    if not ok:
        p = position(db, business_id)
        scope = "daily" if amount_qar > p["daily_remaining"] else "monthly"
        raise BudgetExceeded(scope, amount_qar, p[f"{scope}_remaining"])


def record(
    db: Session,
    *,
    business_id: uuid.UUID,
    kind: str,
    amount_qar: float,
    provider: str | None = None,
    model: str | None = None,
    tokens_in: int = 0,
    tokens_out: int = 0,
    agent_slug: str | None = None,
    task_id: uuid.UUID | None = None,
    approval_id: uuid.UUID | None = None,
    note: str | None = None,
    estimated: bool = False,
) -> SpendLedger:
    """Write a ledger row and advance both budget periods."""
    row = SpendLedger(
        business_id=business_id,
        kind=kind,
        provider=provider,
        model=model,
        amount_qar=amount_qar,
        tokens_in=tokens_in,
        tokens_out=tokens_out,
        agent_slug=agent_slug,
        task_id=task_id,
        approval_id=approval_id,
        note=note,
        estimated=estimated,
    )
    db.add(row)
    for scope in ("daily", "monthly"):
        b = get_budget(db, business_id, scope)
        b.spent_qar = float(b.spent_qar) + amount_qar
    db.flush()
    return row


def enforce_pause(db: Session, business_id: uuid.UUID) -> list[str]:
    """Pause paid workflows when a hard limit is reached. Returns what paused."""
    p = position(db, business_id)
    breached = []
    if p["daily_hard_stop"] and p["daily_remaining"] <= 0:
        breached.append("daily")
    if p["monthly_hard_stop"] and p["monthly_remaining"] <= 0:
        breached.append("monthly")
    if not breached:
        return []
    paused: list[str] = []
    for scope in breached:
        b = get_budget(db, business_id, scope)
        if not b.paused:
            b.paused = True
    for wf in db.scalars(
        select(Workflow).where(Workflow.business_id == business_id, Workflow.enabled.is_(True))
    ).all():
        if float(wf.cost_cap_qar or 0) > 0:
            wf.enabled = False
            paused.append(wf.key)
    db.flush()
    return paused


def reset_pause(db: Session, business_id: uuid.UUID) -> None:
    for scope in ("daily", "monthly"):
        b = get_budget(db, business_id, scope)
        b.paused = False
    db.flush()


def set_limit(db: Session, business_id: uuid.UUID, scope: str, limit_qar: float, hard_stop: bool = True) -> Budget:
    b = get_budget(db, business_id, scope)
    b.limit_qar = limit_qar
    b.hard_stop = hard_stop
    if float(b.spent_qar) < limit_qar:
        b.paused = False
    db.flush()
    return b


def spend_breakdown(db: Session, business_id: uuid.UUID, days: int = 30) -> dict:
    since = datetime.now(timezone.utc) - timedelta(days=days)
    rows = db.scalars(
        select(SpendLedger).where(
            SpendLedger.business_id == business_id, SpendLedger.created_at >= since
        )
    ).all()
    by_kind: dict[str, float] = {}
    by_agent: dict[str, float] = {}
    by_provider: dict[str, float] = {}
    by_day: dict[str, float] = {}
    estimated_total = 0.0
    for r in rows:
        amt = float(r.amount_qar)
        by_kind[r.kind] = round(by_kind.get(r.kind, 0) + amt, 4)
        if r.agent_slug:
            by_agent[r.agent_slug] = round(by_agent.get(r.agent_slug, 0) + amt, 4)
        if r.provider:
            by_provider[r.provider] = round(by_provider.get(r.provider, 0) + amt, 4)
        day = r.created_at.date().isoformat()
        by_day[day] = round(by_day.get(day, 0) + amt, 4)
        if r.estimated:
            estimated_total += amt
    total = round(sum(float(r.amount_qar) for r in rows), 4)
    return {
        "window_days": days,
        "total_qar": total,
        "estimated_share": round(estimated_total / total, 3) if total else 0.0,
        "rows": len(rows),
        "by_kind": by_kind,
        "by_agent": dict(sorted(by_agent.items(), key=lambda kv: -kv[1])[:15]),
        "by_provider": by_provider,
        "by_day": dict(sorted(by_day.items())),
        "tokens_in": sum(r.tokens_in for r in rows),
        "tokens_out": sum(r.tokens_out for r in rows),
    }
