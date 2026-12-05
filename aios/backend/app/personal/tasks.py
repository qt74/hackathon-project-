"""Task triage and the recurrence roll-forward.

The Task Keeper's judgements are rules, not opinions: overdue is a date
comparison, stale is an age, oversized is an estimate over a threshold. That
means the same list always produces the same flags, and none of them can be
invented.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import PersonalGoal, PersonalTask

STALE_DAYS = 10
OVERSIZED_MINUTES = 120
OPEN_STATUSES = ("inbox", "todo", "doing", "blocked")


def _next_occurrence(rule: str, after: date) -> date | None:
    """`daily` | `weekly:<0-6>` | `monthly:<1-28>`. Deliberately small: a rule
    this system cannot compute exactly is a rule it should not pretend to."""
    rule = (rule or "").strip().lower()
    if rule == "daily":
        return after + timedelta(days=1)
    if rule.startswith("weekly:"):
        try:
            want = int(rule.split(":", 1)[1]) % 7
        except ValueError:
            return None
        delta = (want - after.weekday() - 1) % 7 + 1
        return after + timedelta(days=delta)
    if rule.startswith("monthly:"):
        try:
            day = max(1, min(28, int(rule.split(":", 1)[1])))
        except ValueError:
            return None
        month = after.month + 1 if after.day >= day else after.month
        year = after.year + (1 if month > 12 else 0)
        month = month - 12 if month > 12 else month
        return date(year, month, day)
    return None


def roll_recurring(db: Session, user_id: uuid.UUID, *, today: date | None = None) -> list[dict]:
    """When a recurring task is completed, create the next one. Called after a
    completion and when the brief is built, so a missed day does not lose the
    routine."""
    today = today or datetime.now(timezone.utc).date()
    created = []
    done_recurring = db.scalars(
        select(PersonalTask).where(
            PersonalTask.user_id == user_id,
            PersonalTask.recurrence.is_not(None),
            PersonalTask.status == "done",
        )
    ).all()
    for t in done_recurring:
        base = (t.done_at or t.created_at).date()
        nxt = _next_occurrence(t.recurrence, base)
        if nxt is None:
            continue
        exists = db.scalars(
            select(PersonalTask).where(
                PersonalTask.user_id == user_id,
                PersonalTask.title == t.title,
                PersonalTask.recurrence == t.recurrence,
                PersonalTask.status.in_(OPEN_STATUSES),
            )
        ).first()
        if exists is not None:
            continue
        due = datetime.combine(nxt, datetime.min.time(), tzinfo=timezone.utc) + timedelta(hours=20)
        row = PersonalTask(
            user_id=user_id, title=t.title, notes=t.notes, area=t.area,
            priority=t.priority, energy=t.energy,
            estimate_minutes=t.estimate_minutes, due_at=due,
            recurrence=t.recurrence, source="routine", origin_agent="routine-keeper",
            status="todo",
        )
        db.add(row)
        created.append({"title": t.title, "due_on": nxt.isoformat()})
    if created:
        db.flush()
    return created


def triage(db: Session, user_id: uuid.UUID, *, today: date | None = None) -> dict:
    """Everything the Task Keeper can say about the list without guessing."""
    today = today or datetime.now(timezone.utc).date()
    now = datetime.now(timezone.utc)
    tasks = db.scalars(
        select(PersonalTask).where(
            PersonalTask.user_id == user_id, PersonalTask.status.in_(OPEN_STATUSES)
        )
    ).all()
    goals = {
        g.id: g for g in db.scalars(
            select(PersonalGoal).where(PersonalGoal.user_id == user_id)
        ).all()
    }

    def row(t: PersonalTask, **extra) -> dict:
        return {
            "task_id": str(t.id), "title": t.title, "area": t.area,
            "priority": t.priority, "status": t.status,
            "due_at": t.due_at.isoformat() if t.due_at else None,
            "estimate_minutes": t.estimate_minutes, **extra,
        }

    overdue, due_today, due_week, stale, oversized, blocked, uncaptured = [], [], [], [], [], [], []
    by_area: dict[str, int] = {}
    for t in tasks:
        by_area[t.area] = by_area.get(t.area, 0) + 1
        if t.status == "blocked":
            blocked.append(row(t, blocked_reason=t.blocked_reason))
        if t.due_at:
            days = (t.due_at.date() - today).days
            if days < 0:
                overdue.append(row(t, overdue_days=abs(days)))
            elif days == 0:
                due_today.append(row(t))
            elif days <= 7:
                due_week.append(row(t, days_away=days))
        age = (now - t.created_at).days
        if t.status in ("inbox", "todo") and age >= STALE_DAYS:
            stale.append(row(t, age_days=age))
        if (t.estimate_minutes or 0) > OVERSIZED_MINUTES and t.parent_id is None:
            oversized.append(row(t, estimate_minutes=t.estimate_minutes))
        if t.status == "inbox":
            uncaptured.append(row(t, age_days=age))

    overdue.sort(key=lambda r: -r["overdue_days"])
    stale.sort(key=lambda r: -r["age_days"])

    return {
        "today": today.isoformat(),
        "open_total": len(tasks),
        "by_area": by_area,
        "by_status": {
            s: len([t for t in tasks if t.status == s]) for s in OPEN_STATUSES
        },
        "inbox": uncaptured,
        "overdue": overdue,
        "due_today": due_today,
        "due_this_week": due_week,
        "stale": stale,
        "oversized": oversized,
        "blocked": blocked,
        "goals_without_tasks": [
            {"goal_id": str(g.id), "title": g.title, "area": g.area}
            for gid, g in goals.items()
            if g.status == "active" and not any(t.goal_id == gid for t in tasks)
        ],
        "thresholds": {
            "stale_after_days": STALE_DAYS,
            "oversized_over_minutes": OVERSIZED_MINUTES,
        },
        "data_quality": "actual",
    }


def top_three(db: Session, user_id: uuid.UUID, *, today: date | None = None,
              locale: str = "en") -> list[dict]:
    """The three things worth doing, with the reason attached to each."""
    from .planner import OPEN_STATUSES as _open, score_task

    today = today or datetime.now(timezone.utc).date()
    goal_ids = {
        g.id for g in db.scalars(
            select(PersonalGoal).where(
                PersonalGoal.user_id == user_id, PersonalGoal.status == "active"
            )
        ).all()
    }
    tasks = db.scalars(
        select(PersonalTask).where(
            PersonalTask.user_id == user_id,
            PersonalTask.status.in_([s for s in _open if s != "blocked"]),
        )
    ).all()
    scored = []
    for t in tasks:
        sc, why = score_task(t, today=today, goal_ids=goal_ids, locale=locale)
        scored.append(
            {
                "task_id": str(t.id), "title": t.title, "area": t.area,
                "priority": t.priority, "estimate_minutes": t.estimate_minutes,
                "due_at": t.due_at.isoformat() if t.due_at else None,
                "score": round(sc, 1), "why": why,
            }
        )
    scored.sort(key=lambda r: -r["score"])
    return scored[:3]


def routines_report(db: Session, user_id: uuid.UUID, *, today: date | None = None) -> dict:
    """Recurring tasks and whether they are actually still happening."""
    today = today or datetime.now(timezone.utc).date()
    rows = db.scalars(
        select(PersonalTask).where(
            PersonalTask.user_id == user_id, PersonalTask.recurrence.is_not(None)
        ).order_by(PersonalTask.created_at)
    ).all()

    by_title: dict[str, dict] = {}
    for t in rows:
        key = t.title.strip().lower()
        entry = by_title.setdefault(
            key,
            {"title": t.title, "recurrence": t.recurrence, "area": t.area,
             "completions": 0, "last_done_on": None, "open": False},
        )
        if t.status == "done" and t.done_at:
            entry["completions"] += 1
            d = t.done_at.date()
            if entry["last_done_on"] is None or d > date.fromisoformat(entry["last_done_on"]):
                entry["last_done_on"] = d.isoformat()
        if t.status in OPEN_STATUSES:
            entry["open"] = True

    routines, lapsed = [], []
    for entry in by_title.values():
        last = entry["last_done_on"]
        gap = (today - date.fromisoformat(last)).days if last else None
        entry["days_since_last"] = gap
        expected = {"daily": 1}.get(entry["recurrence"], 7)
        entry["lapsed"] = gap is not None and gap > expected * 3
        routines.append(entry)
        if entry["lapsed"]:
            lapsed.append(entry)

    routines.sort(key=lambda r: (r["days_since_last"] is None, -(r["days_since_last"] or 0)))
    return {
        "today": today.isoformat(),
        "routines": routines,
        "lapsed": lapsed,
        "count": len(routines),
        "data_quality": "actual",
        "note": "A routine is 'lapsed' when it has been missed for over three of its own cycles.",
    }
