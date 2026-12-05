"""The day planner. Arithmetic, not a language model.

Given your hours, your fixed commitments and your open tasks, it works out
what fits in today and — the part that makes it trustworthy — what does not.
A planner that silently drops the overflow teaches you to distrust it, so the
overflow is returned, counted, with the reason.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import DailyPlan, PersonalGoal, PersonalProfile, PersonalTask

PRIORITY_WEIGHT = {"p0": 100, "p1": 60, "p2": 30, "p3": 10}
ENERGY_RANK = {"high": 2, "medium": 1, "low": 0}
OPEN_STATUSES = ("inbox", "todo", "doing", "blocked")


def tzinfo_for(profile: PersonalProfile | None) -> ZoneInfo:
    name = (profile.timezone if profile else None) or "Asia/Qatar"
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def _hhmm(value: str | None, fallback: str) -> time:
    raw = (value or fallback).strip()
    try:
        h, m = raw.split(":")
        return time(int(h), int(m))
    except (ValueError, AttributeError):
        h, m = fallback.split(":")
        return time(int(h), int(m))


def get_profile(db: Session, user_id: uuid.UUID) -> PersonalProfile:
    """The profile, created with sane defaults on first use."""
    row = db.scalars(
        select(PersonalProfile).where(PersonalProfile.user_id == user_id)
    ).first()
    if row is None:
        row = PersonalProfile(user_id=user_id)
        db.add(row)
        db.flush()
    return row


def _ar(locale: str | None) -> bool:
    """Arabic is chosen by the caller; the arithmetic above it never changes."""
    return (locale or "en").lower().startswith("ar")


def score_task(t: PersonalTask, *, today: date, goal_ids: set[uuid.UUID],
               locale: str = "en") -> tuple[float, list[str]]:
    """Why this task is near the top. The reasons travel with the score, so
    the plan can always answer 'why is this first?' — in the language asked
    for, from the same arithmetic either way."""
    ar = (locale or "en").lower().startswith("ar")
    reasons: list[str] = []
    score = float(PRIORITY_WEIGHT.get(t.priority, 30))
    reasons.append(f"الأولوية {t.priority}" if ar else f"priority {t.priority}")

    if t.due_at is not None:
        due_local = t.due_at.date()
        days = (due_local - today).days
        if days < 0:
            score += 120
            reasons.append(
                f"متأخرة {abs(days)} يوماً" if ar else f"overdue by {abs(days)} day(s)"
            )
        elif days == 0:
            score += 80
            reasons.append("مستحقة اليوم" if ar else "due today")
        elif days == 1:
            score += 40
            reasons.append("مستحقة غداً" if ar else "due tomorrow")
        elif days <= 7:
            score += 20
            reasons.append(f"مستحقة بعد {days} أيام" if ar else f"due in {days} days")
    if t.status == "doing":
        score += 25
        reasons.append("بدأت بالفعل" if ar else "already started")
    if t.goal_id and t.goal_id in goal_ids:
        score += 15
        reasons.append("تخدم هدفاً نشطاً" if ar else "serves an active goal")

    age_days = (datetime.now(timezone.utc) - t.created_at).days
    if age_days >= 3:
        bump = min(20, age_days)
        score += bump
        reasons.append(f"تنتظر {age_days} يوماً" if ar else f"waiting {age_days} day(s)")
    return score, reasons


def _free_intervals(
    day_start: datetime, day_end: datetime, busy: list[tuple[datetime, datetime]]
) -> list[list[datetime]]:
    free: list[list[datetime]] = [[day_start, day_end]]
    for b_start, b_end in sorted(busy):
        out: list[list[datetime]] = []
        for f_start, f_end in free:
            if b_end <= f_start or b_start >= f_end:
                out.append([f_start, f_end])
                continue
            if b_start > f_start:
                out.append([f_start, min(b_start, f_end)])
            if b_end < f_end:
                out.append([max(b_end, f_start), f_end])
        free = out
    return [f for f in free if (f[1] - f[0]).total_seconds() >= 600]


def build_plan(
    db: Session,
    user_id: uuid.UUID,
    *,
    plan_date: date | None = None,
    include_study_block: bool = True,
    study_minutes_due: int = 0,
    locale: str | None = None,
) -> dict:
    """Compute one day. Pure read; nothing is written here."""
    profile = get_profile(db, user_id)
    locale = locale or profile.locale or "en"
    tz = tzinfo_for(profile)
    today = plan_date or datetime.now(tz).date()

    start_t = _hhmm(profile.day_start, "08:00")
    end_t = _hhmm(profile.day_end, "22:00")
    day_start = datetime.combine(today, start_t, tzinfo=tz)
    day_end = datetime.combine(today, end_t, tzinfo=tz)
    if day_end <= day_start:
        day_end = day_start + timedelta(hours=8)

    deep_start = datetime.combine(today, _hhmm(profile.deep_work_start, "09:00"), tzinfo=tz)
    deep_end = datetime.combine(today, _hhmm(profile.deep_work_end, "12:00"), tzinfo=tz)

    is_rest_day = today.weekday() in (profile.rest_days or [])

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
            PersonalTask.status.in_(OPEN_STATUSES),
        )
    ).all()

    # Fixed commitments are immovable: the plan is built around them.
    fixed: list[tuple[datetime, datetime, PersonalTask]] = []
    candidates: list[PersonalTask] = []
    for t in tasks:
        if t.fixed_start is not None and t.fixed_start.astimezone(tz).date() == today:
            s = t.fixed_start.astimezone(tz)
            fixed.append((s, s + timedelta(minutes=max(15, t.estimate_minutes or 30)), t))
        elif t.status in ("blocked", "inbox"):
            # Blocked work cannot move, and something in the inbox has not been
            # accepted yet: an agent may put a task there, but only you decide
            # that it takes a slot in your day.
            continue
        elif t.fixed_start is None:
            candidates.append(t)

    blocks: list[dict] = []
    for s, e, t in sorted(fixed):
        blocks.append(
            {
                "kind": "commitment",
                "task_id": str(t.id),
                "title": t.title,
                "area": t.area,
                "start": s.isoformat(),
                "end": e.isoformat(),
                "minutes": int((e - s).total_seconds() // 60),
                "why": ["a fixed commitment"],
            }
        )

    busy = [(s, e) for s, e, _ in fixed]
    free = _free_intervals(day_start, day_end, busy)
    available_minutes = int(sum((f[1] - f[0]).total_seconds() // 60 for f in free))

    # The study block is reserved before general work, because revision that
    # slips to the end of a day does not happen.
    reserved_study = 0
    if include_study_block and study_minutes_due > 0 and not is_rest_day and free:
        reserved_study = min(study_minutes_due, profile.study_minutes_target or 90)
        placed = False
        for f in free:
            span = int((f[1] - f[0]).total_seconds() // 60)
            if span >= reserved_study:
                s = f[0]
                e = s + timedelta(minutes=reserved_study)
                blocks.append(
                    {
                        "kind": "study",
                        "task_id": None,
                        "title": (
                            f"دراسة — {reserved_study} دقيقة مراجعة مستحقة"
                            if _ar(locale) else
                            f"Study — {reserved_study} min of revision due"
                        ),
                        "area": "study",
                        "start": s.isoformat(),
                        "end": e.isoformat(),
                        "minutes": reserved_study,
                        "why": [
                            "مواضيع مستحقة للمراجعة اليوم" if _ar(locale)
                            else "topics are due for review today"
                        ],
                    }
                )
                f[0] = e
                placed = True
                break
        if not placed:
            reserved_study = 0

    scored = []
    for t in candidates:
        sc, why = score_task(t, today=today, goal_ids=goal_ids, locale=locale)
        scored.append((sc, why, t))
    scored.sort(key=lambda x: (-x[0], x[2].created_at))

    focus = max(15, profile.focus_block_minutes or 50)
    brk = max(0, profile.break_minutes or 10)
    unscheduled: list[dict] = []

    def _prefers_deep(t: PersonalTask) -> bool:
        return ENERGY_RANK.get(t.energy, 1) >= 2

    for sc, why, t in scored:
        need = max(10, t.estimate_minutes or 30)
        if is_rest_day and t.priority not in ("p0", "p1"):
            unscheduled.append(
                {"task_id": str(t.id), "title": t.title, "area": t.area,
                 "minutes": need,
                 "reason": "اليوم يوم راحة" if _ar(locale) else "today is a rest day"}
            )
            continue

        # Demanding work gets the deep-work window first, if any of it is left.
        ordered = sorted(
            free,
            key=lambda f: (
                0 if (_prefers_deep(t) and f[0] < deep_end and f[1] > deep_start) else 1,
                f[0],
            ),
        )
        placed = False
        for f in ordered:
            span = int((f[1] - f[0]).total_seconds() // 60)
            if span < min(need, 15):
                continue
            minutes = min(need, span, focus if need > focus else need)
            s = f[0]
            e = s + timedelta(minutes=minutes)
            # A block shorter than the estimate starts the task, it does not
            # finish it. The remainder is counted, not hidden: a planner that
            # slices a three-hour job into fifty minutes and reports the day as
            # complete is lying to you.
            remaining = max(0, need - minutes)
            blocks.append(
                {
                    "kind": "task",
                    "task_id": str(t.id),
                    "title": t.title,
                    "area": t.area,
                    "start": s.isoformat(),
                    "end": e.isoformat(),
                    "minutes": minutes,
                    "partial": remaining > 0,
                    "remaining_minutes": remaining,
                    "estimate_minutes": need,
                    "score": round(sc, 1),
                    "why": why,
                }
            )
            f[0] = e + timedelta(minutes=brk if minutes >= focus else 0)
            placed = True
            break
        if not placed:
            unscheduled.append(
                {
                    "task_id": str(t.id), "title": t.title, "area": t.area,
                    "minutes": need, "priority": t.priority,
                    "reason": (
                        "لم تبقَ فترة حرة طويلة بما يكفي اليوم"
                        if _ar(locale) else "no free slot long enough is left today"
                    ),
                }
            )

    blocks.sort(key=lambda b: b["start"])
    planned = sum(b["minutes"] for b in blocks if b["kind"] != "commitment")
    committed = sum(b["minutes"] for b in blocks if b["kind"] == "commitment")
    started_only = [b for b in blocks if b.get("remaining_minutes")]
    unfinished = sum(b["remaining_minutes"] for b in started_only)
    overflow = sum(u["minutes"] for u in unscheduled) + unfinished

    return {
        "plan_date": today.isoformat(),
        "timezone": str(tz),
        "is_rest_day": is_rest_day,
        "blocks": blocks,
        "unscheduled": unscheduled,
        "stats": {
            "available_minutes": available_minutes,
            "committed_minutes": committed,
            "planned_minutes": planned,
            "study_minutes": reserved_study,
            "free_minutes_left": max(0, available_minutes - planned),
            # Work that will not be finished today: what did not fit at all,
            # plus the unfinished remainder of everything only started.
            "overflow_minutes": overflow,
            "unfinished_minutes": unfinished,
            "tasks_considered": len(candidates),
            "tasks_scheduled": len([b for b in blocks if b["kind"] == "task"]),
            "tasks_started_not_finished": len(started_only),
            "tasks_unscheduled": len(unscheduled),
        },
        "method": (
            "تُقيَّم المهام بالأولوية وقرب الموعد النهائي وهل بدأت فعلاً وهل تخدم هدفاً "
            "نشطاً وكم انتظرت. ثم تُوضع في الفجوات التي تتركها مواعيدك الثابتة، والعمل "
            "الثقيل أولاً في نافذة تركيزك. والمهمة الأكبر من فترة تركيز واحدة تبدأ ولا "
            "تنتهي، ويُحتسب باقيها في «الدقائق غير المنجزة». وما لا يتسع له الوقت أصلاً "
            "يُذكر ولا يُحذف."
            if _ar(locale) else
            "Tasks are scored on priority, how close the deadline is, whether they are "
            "already started, whether they serve an active goal, and how long they have "
            "been waiting. They are then placed into the gaps left by your fixed "
            "commitments, demanding work first into your deep-work window. A task larger "
            "than one focus block is started, not finished, and the remainder is counted "
            "in `unfinished_minutes`. Anything that does not fit at all is listed rather "
            "than dropped."
        ),
    }


def save_plan(db: Session, user_id: uuid.UUID, computed: dict, *, narrative: str | None = None,
              simulated: bool = True) -> DailyPlan:
    plan_date = date.fromisoformat(computed["plan_date"])
    row = db.scalars(
        select(DailyPlan).where(
            DailyPlan.user_id == user_id, DailyPlan.plan_date == plan_date
        )
    ).first()
    if row is None:
        row = DailyPlan(user_id=user_id, plan_date=plan_date)
        db.add(row)
    row.blocks = computed["blocks"]
    row.unscheduled = computed["unscheduled"]
    row.stats = computed["stats"]
    row.generated_at = datetime.now(timezone.utc)
    if narrative is not None:
        row.narrative = narrative
        row.narrative_simulated = simulated
    db.flush()
    return row


def review_day(db: Session, user_id: uuid.UUID, *, plan_date: date | None = None) -> dict:
    """What was planned against what actually happened. Measured, not asked."""
    profile = get_profile(db, user_id)
    tz = tzinfo_for(profile)
    today = plan_date or datetime.now(tz).date()
    plan = db.scalars(
        select(DailyPlan).where(DailyPlan.user_id == user_id, DailyPlan.plan_date == today)
    ).first()

    start = datetime.combine(today, time(0, 0), tzinfo=tz)
    end = start + timedelta(days=1)
    done = db.scalars(
        select(PersonalTask).where(
            PersonalTask.user_id == user_id,
            PersonalTask.done_at.is_not(None),
            PersonalTask.done_at >= start,
            PersonalTask.done_at < end,
        )
    ).all()
    done_ids = {str(t.id) for t in done}

    planned_ids = (
        [b["task_id"] for b in (plan.blocks or []) if b.get("task_id")] if plan else []
    )
    planned_unique = list(dict.fromkeys(planned_ids))
    kept = [i for i in planned_unique if i in done_ids]
    missed = [i for i in planned_unique if i not in done_ids]
    unplanned = [t for t in done if str(t.id) not in set(planned_unique)]

    return {
        "plan_date": today.isoformat(),
        "had_plan": plan is not None,
        "planned_tasks": len(planned_unique),
        "completed_from_plan": len(kept),
        "missed_from_plan": len(missed),
        "completed_off_plan": len(unplanned),
        "completion_rate_pct": (
            round(100 * len(kept) / len(planned_unique), 1) if planned_unique else None
        ),
        "minutes_done": sum(t.actual_minutes or t.estimate_minutes or 0 for t in done),
        "missed": [
            {"task_id": i, "title": next((b["title"] for b in (plan.blocks or [])
                                          if b.get("task_id") == i), "")}
            for i in missed
        ],
        "off_plan": [{"task_id": str(t.id), "title": t.title, "area": t.area} for t in unplanned],
        "data_quality": "actual",
    }


def build_week(db: Session, user_id: uuid.UUID, *, start: date | None = None) -> dict:
    """The seven days ahead: what is due, what is fixed, and how loaded it is."""
    profile = get_profile(db, user_id)
    tz = tzinfo_for(profile)
    today = start or datetime.now(tz).date()
    end = today + timedelta(days=6)

    tasks = db.scalars(
        select(PersonalTask).where(
            PersonalTask.user_id == user_id, PersonalTask.status.in_(OPEN_STATUSES)
        )
    ).all()
    goals = db.scalars(
        select(PersonalGoal).where(
            PersonalGoal.user_id == user_id, PersonalGoal.status == "active"
        )
    ).all()

    days = []
    for i in range(7):
        d = today + timedelta(days=i)
        due = [t for t in tasks if t.due_at and t.due_at.astimezone(tz).date() == d]
        fixed = [t for t in tasks if t.fixed_start and t.fixed_start.astimezone(tz).date() == d]
        load = sum(t.estimate_minutes or 30 for t in due + fixed)
        days.append(
            {
                "date": d.isoformat(),
                "weekday": d.strftime("%a"),
                "is_rest_day": d.weekday() in (profile.rest_days or []),
                "due": [{"task_id": str(t.id), "title": t.title, "area": t.area,
                         "priority": t.priority} for t in due],
                "commitments": [{"task_id": str(t.id), "title": t.title,
                                 "start": t.fixed_start.astimezone(tz).isoformat()}
                                for t in fixed],
                "committed_minutes": load,
            }
        )

    overdue = [t for t in tasks if t.due_at and t.due_at.astimezone(tz).date() < today]
    unscheduled_work = sum(
        t.estimate_minutes or 30 for t in tasks
        if not t.due_at or t.due_at.astimezone(tz).date() > end
    )
    working_days = len([d for d in days if not d["is_rest_day"]])
    hours_per_day = max(
        0,
        (
            datetime.combine(today, _hhmm(profile.day_end, "22:00"))
            - datetime.combine(today, _hhmm(profile.day_start, "08:00"))
        ).total_seconds() // 60,
    )
    capacity = int(hours_per_day * working_days)
    booked = sum(d["committed_minutes"] for d in days)

    return {
        "start": today.isoformat(),
        "end": end.isoformat(),
        "days": days,
        "overdue_count": len(overdue),
        "capacity_minutes": capacity,
        "booked_minutes": booked,
        "load_pct": round(100 * booked / capacity, 1) if capacity else None,
        "backlog_minutes": unscheduled_work,
        "goals": [
            {
                "goal_id": str(g.id), "title": g.title, "area": g.area,
                "target_date": g.target_date.isoformat() if g.target_date else None,
                "days_left": (g.target_date - today).days if g.target_date else None,
                "open_tasks": len([t for t in tasks if t.goal_id == g.id]),
                "progress_note": g.progress_note,
            }
            for g in goals
        ],
        "goals_adrift": [
            {"goal_id": str(g.id), "title": g.title}
            for g in goals
            if not any(t.goal_id == g.id for t in tasks)
        ],
        "data_quality": "actual",
    }
