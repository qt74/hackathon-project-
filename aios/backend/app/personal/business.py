"""The one bridge between the personal workspace and the company OS.

It is deliberately one-way and read-only. The Business Manager reads what the
company's own analysis already computed — stock cover, margin, metrics that
moved, the competitive position, what is waiting on an approval — and turns
each evidenced flag into something on *your* list. It never writes to the
business: the company's own agents do that, under their own approval rules.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Approval, Business, PersonalTask, Task

FLAG_AREA = "business"
# Flags older than this are not re-raised as new tasks; the existing one stands.
DEDUPE_WINDOW_DAYS = 14


def business_snapshot(db: Session, business_id: uuid.UUID, *, locale: str = "en") -> dict:
    """What the company already knows, summarised for one person to read.

    ``locale`` words the note only. The flags themselves are the company
    engine's own statements, shown verbatim with their evidence: translating
    them here would put words the analysis never produced beside its numbers.
    """
    from ..tools import competitive
    from ..tools.analysis import business_health

    health = business_health(db, business_id)
    scores = competitive.score_all(db, business_id=business_id, persist=False)
    us = scores.get("us") or {}
    leader = None
    rivals = [c for c in scores.get("competitors", []) if c.get("total") is not None]
    if rivals:
        leader = max(rivals, key=lambda c: c["total"])

    pending = db.scalars(
        select(Approval).where(
            Approval.business_id == business_id, Approval.status == "pending"
        ).order_by(Approval.created_at)
    ).all()
    open_tasks = db.scalar(
        select(Task.id).where(
            Task.business_id == business_id,
            Task.status.in_(["queued", "assigned", "running", "review"]),
        ).limit(1)
    )

    flags = health.get("flags", [])
    return {
        "flags": flags,
        "flag_count": len(flags),
        "high_flags": [f for f in flags if f.get("severity") == "high"],
        "metrics": health.get("metrics", {}),
        "inventory": {
            k: health.get("inventory", {}).get(k)
            for k in ("reorder_now", "dead_stock_value_qar")
            if health.get("inventory")
        },
        "competitive": {
            "us_total": us.get("total"),
            "us_coverage": us.get("coverage"),
            "leader_name": leader.get("name") if leader else None,
            "leader_total": leader.get("total") if leader else None,
            "gap": (
                round(leader["total"] - us["total"], 1)
                if leader and us.get("total") is not None else None
            ),
        },
        "approvals_waiting": [
            {
                "approval_id": str(a.id), "kind": a.kind, "title": a.title,
                "estimated_cost_qar": float(a.estimated_cost_qar or 0),
                "waiting_hours": round(
                    (datetime.now(timezone.utc) - a.created_at).total_seconds() / 3600, 1
                ),
            }
            for a in pending
        ],
        "has_open_company_work": bool(open_tasks),
        "data_quality": "actual",
        "note": (
            "مقروء من نظام الشركة. تحمل الأرقام وسم الجودة نفسه الذي تحمله بيانات "
            "الأعمال — وتبقى الصفوف التوضيحية موسومة كذلك. وتُعرض ملاحظات التحليل "
            "بنصها الإنجليزي كما أنتجها محرّك الشركة، مع دليلها."
            if (locale or "en").lower().startswith("ar") else
            "Read from the company OS. Figures carry whatever quality label the "
            "business data has — demonstration rows stay labelled as such."
        ),
    }


def flags_to_tasks(
    db: Session, *, user_id: uuid.UUID, business_id: uuid.UUID, snapshot: dict | None = None,
    limit: int = 5,
) -> list[dict]:
    """Turn evidenced business flags into tasks in your inbox.

    They land in ``inbox``, not in today's plan: the Business Manager proposes,
    you decide. A flag already on the list is not raised twice.
    """
    snap = snapshot or business_snapshot(db, business_id)
    since = datetime.now(timezone.utc) - timedelta(days=DEDUPE_WINDOW_DAYS)
    existing = db.scalars(
        select(PersonalTask).where(
            PersonalTask.user_id == user_id,
            PersonalTask.area == FLAG_AREA,
            PersonalTask.created_at >= since,
        )
    ).all()
    seen = {(t.title or "").strip().lower() for t in existing}

    created = []
    for f in sorted(
        snap.get("flags", []),
        key=lambda f: {"high": 0, "medium": 1, "low": 2}.get(f.get("severity"), 3),
    ):
        statement = (f.get("statement") or "").strip()
        if not statement or not f.get("evidence"):
            # No evidence, no task. The company's own rule, kept here.
            continue
        title = statement if len(statement) <= 180 else statement[:177] + "..."
        if title.strip().lower() in seen:
            continue
        row = PersonalTask(
            user_id=user_id,
            title=title,
            notes=(
                f"From Elegant Baby's health check.\n"
                f"Evidence: {f.get('evidence')}\n"
                f"The company agent that owns this: {f.get('owner_agent') or 'unassigned'}"
            ),
            area=FLAG_AREA,
            status="inbox",
            priority="p1" if f.get("severity") == "high" else "p2",
            estimate_minutes=30,
            source="agent",
            origin_agent="business-manager",
        )
        db.add(row)
        seen.add(title.strip().lower())
        created.append({"title": title, "severity": f.get("severity"),
                        "evidence": f.get("evidence")})
        if len(created) >= limit:
            break
    if created:
        db.flush()
    return created


def default_business(db: Session) -> Business | None:
    return db.scalars(select(Business).order_by(Business.created_at)).first()
