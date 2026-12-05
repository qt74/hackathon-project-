"""The personal workspace API.

Everything under ``/api/me`` is scoped to the authenticated user — never to a
business — so one account's day, study and money are invisible to another's,
whatever their role in the company.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..deps import Db, Me
from ..models import (
    DailyPlan,
    PersonalAgent,
    PersonalAgentRun,
    PersonalExpense,
    PersonalGoal,
    PersonalProfile,
    PersonalTask,
    RecurringCommitment,
    StudySubject,
    StudySession,
    StudyTopic,
)
from ..personal import brief as brief_engine
from ..personal import business as business_bridge
from ..personal import install as install_mod
from ..personal import money as money_engine
from ..personal import planner, study
from ..personal import tasks as task_engine
from ..personal.runner import AgentPaused, PersonalAgentError, run_agent
from ..personal.team import ARABIC, KNOWN_TOOLS, KNOWN_TOOLS_AR, TEAM, TEAM_BY_SLUG
from ..security import audit

router = APIRouter(prefix="/me", tags=["personal"])

AREAS = ("life", "study", "business", "money", "admin", "health")


# ---------------------------------------------------------------------------
# schemas
# ---------------------------------------------------------------------------
class ProfileIn(BaseModel):
    display_name: str | None = Field(default=None, max_length=120)
    timezone: str | None = Field(default=None, max_length=64)
    locale: str | None = Field(default=None, pattern="^(en|ar)$")
    day_start: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    day_end: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    deep_work_start: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    deep_work_end: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    focus_block_minutes: int | None = Field(default=None, ge=10, le=240)
    break_minutes: int | None = Field(default=None, ge=0, le=60)
    study_minutes_target: int | None = Field(default=None, ge=0, le=600)
    rest_days: list[int] | None = None
    monthly_budget_qar: float | None = Field(default=None, ge=0)


class TaskIn(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    notes: str | None = None
    area: str = Field(default="life")
    priority: str = Field(default="p2", pattern="^p[0-3]$")
    energy: str = Field(default="medium", pattern="^(low|medium|high)$")
    estimate_minutes: int = Field(default=30, ge=5, le=600)
    due_at: datetime | None = None
    fixed_start: datetime | None = None
    recurrence: str | None = Field(default=None, max_length=24)
    goal_id: str | None = None
    subject_id: str | None = None
    status: str = Field(default="todo")


class TaskPatch(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=300)
    notes: str | None = None
    area: str | None = None
    priority: str | None = Field(default=None, pattern="^p[0-3]$")
    energy: str | None = Field(default=None, pattern="^(low|medium|high)$")
    estimate_minutes: int | None = Field(default=None, ge=5, le=600)
    actual_minutes: int | None = Field(default=None, ge=0, le=1440)
    due_at: datetime | None = None
    fixed_start: datetime | None = None
    status: str | None = None
    blocked_reason: str | None = None
    recurrence: str | None = None


class GoalIn(BaseModel):
    title: str = Field(min_length=2, max_length=300)
    why: str | None = None
    area: str = Field(default="life")
    horizon: str = Field(default="month")
    target_date: date | None = None
    measure: str | None = None


class SubjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    name_ar: str | None = None
    code: str | None = None
    exam_date: date | None = None
    weekly_target_minutes: int = Field(default=180, ge=0, le=3000)
    notes: str | None = None


class TopicIn(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    notes: str | None = None


class ReviewIn(BaseModel):
    recall: str = Field(pattern="^(again|hard|good|easy)$")
    minutes: int = Field(default=0, ge=0, le=600)
    score_pct: float | None = Field(default=None, ge=0, le=100)
    note: str | None = None


class ExpenseIn(BaseModel):
    amount_qar: float = Field(gt=0)
    category: str = Field(default="other", max_length=32)
    occurred_on: date | None = None
    note: str | None = Field(default=None, max_length=300)
    method: str | None = Field(default=None, max_length=32)


class CommitmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    amount_qar: float = Field(gt=0)
    cadence: str = Field(default="monthly", pattern="^(weekly|monthly|quarterly|yearly)$")
    category: str = Field(default="bills", max_length=32)
    next_due_on: date
    auto_pay: bool = False
    note: str | None = Field(default=None, max_length=300)


class RunIn(BaseModel):
    request: str = Field(default="", max_length=4000)
    payload: dict = Field(default_factory=dict)
    narrate: bool = True
    # The language this answer is written in. Omitted, the profile decides.
    locale: str | None = Field(default=None, pattern="^(en|ar)$")


class AgentPatch(BaseModel):
    enabled: bool | None = None
    status: str | None = Field(default=None, pattern="^(idle|paused)$")


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _ensure_installed(db, user):
    count = db.scalars(
        select(PersonalAgent).where(PersonalAgent.user_id == user.id)
    ).first()
    if count is None:
        install_mod.install(db, user)
        db.commit()


def _own_task(db, user, task_id: str) -> PersonalTask:
    try:
        row = db.get(PersonalTask, uuid.UUID(task_id))
    except ValueError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "not a valid id") from None
    if row is None or row.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")
    return row


def _task_out(t: PersonalTask) -> dict:
    return {
        "id": str(t.id), "title": t.title, "notes": t.notes, "area": t.area,
        "status": t.status, "priority": t.priority, "energy": t.energy,
        "estimate_minutes": t.estimate_minutes, "actual_minutes": t.actual_minutes,
        "due_at": t.due_at.isoformat() if t.due_at else None,
        "fixed_start": t.fixed_start.isoformat() if t.fixed_start else None,
        "recurrence": t.recurrence, "source": t.source, "origin_agent": t.origin_agent,
        "blocked_reason": t.blocked_reason,
        "goal_id": str(t.goal_id) if t.goal_id else None,
        "done_at": t.done_at.isoformat() if t.done_at else None,
        "created_at": t.created_at.isoformat(),
    }


# ---------------------------------------------------------------------------
# the brief
# ---------------------------------------------------------------------------
@router.get("/brief")
def get_brief(db: Db, me: Me, on: date | None = None,
              lang: str | None = Query(default=None, pattern="^(en|ar)$")):
    """Everything the Chief of Staff reads, computed. No model is called here."""
    _ensure_installed(db, me)
    lang = lang or planner.get_profile(db, me.id).locale or "en"
    data = brief_engine.assemble(
        db, user_id=me.id, business_id=me.business_id, today=on, locale=lang
    )
    data["narrative"] = brief_engine.narrate(data, locale=lang)
    data["narrative_simulated"] = True
    db.commit()
    return data


@router.get("/review")
def get_review(db: Db, me: Me, on: date | None = None):
    return planner.review_day(db, me.id, plan_date=on)


@router.get("/week")
def get_week(db: Db, me: Me):
    return planner.build_week(db, me.id)


# ---------------------------------------------------------------------------
# plan
# ---------------------------------------------------------------------------
@router.get("/plan")
def get_plan(db: Db, me: Me, on: date | None = None,
             lang: str | None = Query(default=None, pattern="^(en|ar)$")):
    st = study.study_state(db, me.id, today=on, locale=lang)
    plan = planner.build_plan(
        db, me.id, plan_date=on, study_minutes_due=st["due_minutes"], locale=lang
    )
    db.commit()
    return plan


@router.post("/plan/rebuild")
def rebuild_plan(db: Db, me: Me, on: date | None = None,
                 lang: str | None = Query(default=None, pattern="^(en|ar)$")):
    st = study.study_state(db, me.id, today=on, locale=lang)
    plan = planner.build_plan(
        db, me.id, plan_date=on, study_minutes_due=st["due_minutes"], locale=lang
    )
    planner.save_plan(db, me.id, plan)
    db.commit()
    return plan


# ---------------------------------------------------------------------------
# tasks
# ---------------------------------------------------------------------------
@router.get("/tasks")
def list_tasks(db: Db, me: Me, status_filter: str | None = Query(default=None, alias="status"),
               area: str | None = None, limit: int = Query(default=200, le=500)):
    stmt = select(PersonalTask).where(PersonalTask.user_id == me.id)
    if status_filter:
        stmt = stmt.where(PersonalTask.status == status_filter)
    if area:
        stmt = stmt.where(PersonalTask.area == area)
    rows = db.scalars(stmt.order_by(PersonalTask.created_at.desc()).limit(limit)).all()
    return {"tasks": [_task_out(t) for t in rows], "count": len(rows)}


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
def create_task(body: TaskIn, db: Db, me: Me):
    if body.area not in AREAS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"area must be one of {AREAS}")
    if body.status not in ("inbox", "todo", "doing", "blocked"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "a new task cannot start done")
    row = PersonalTask(
        user_id=me.id, title=body.title.strip(), notes=body.notes, area=body.area,
        priority=body.priority, energy=body.energy,
        estimate_minutes=body.estimate_minutes, due_at=body.due_at,
        fixed_start=body.fixed_start, recurrence=body.recurrence,
        status=body.status, source="owner",
        goal_id=uuid.UUID(body.goal_id) if body.goal_id else None,
        subject_id=uuid.UUID(body.subject_id) if body.subject_id else None,
    )
    db.add(row)
    db.commit()
    return _task_out(row)


@router.patch("/tasks/{task_id}")
def update_task(task_id: str, body: TaskPatch, db: Db, me: Me):
    t = _own_task(db, me, task_id)
    data = body.model_dump(exclude_unset=True)
    if "area" in data and data["area"] not in AREAS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"area must be one of {AREAS}")
    if "status" in data:
        if data["status"] not in ("inbox", "todo", "doing", "blocked", "done", "dropped"):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "unknown status")
        if data["status"] == "done" and t.done_at is None:
            t.done_at = datetime.now(timezone.utc)
        if data["status"] != "done":
            t.done_at = None
    for k, v in data.items():
        setattr(t, k, v)
    db.flush()
    # Completing a recurring task immediately creates its next occurrence.
    rolled = task_engine.roll_recurring(db, me.id) if t.status == "done" and t.recurrence else []
    db.commit()
    return {**_task_out(t), "recurrence_created": rolled}


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: str, db: Db, me: Me):
    t = _own_task(db, me, task_id)
    db.delete(t)
    db.commit()


@router.get("/tasks/triage")
def get_triage(db: Db, me: Me):
    return task_engine.triage(db, me.id)


# ---------------------------------------------------------------------------
# goals
# ---------------------------------------------------------------------------
@router.get("/goals")
def list_goals(db: Db, me: Me):
    rows = db.scalars(
        select(PersonalGoal).where(PersonalGoal.user_id == me.id)
        .order_by(PersonalGoal.created_at.desc())
    ).all()
    return {
        "goals": [
            {
                "id": str(g.id), "title": g.title, "why": g.why, "area": g.area,
                "horizon": g.horizon,
                "target_date": g.target_date.isoformat() if g.target_date else None,
                "measure": g.measure, "status": g.status,
                "progress_note": g.progress_note,
            }
            for g in rows
        ]
    }


@router.post("/goals", status_code=status.HTTP_201_CREATED)
def create_goal(body: GoalIn, db: Db, me: Me):
    row = PersonalGoal(
        user_id=me.id, title=body.title.strip(), why=body.why, area=body.area,
        horizon=body.horizon, target_date=body.target_date, measure=body.measure,
    )
    db.add(row)
    db.commit()
    return {"id": str(row.id), "title": row.title}


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(goal_id: str, db: Db, me: Me):
    row = db.get(PersonalGoal, uuid.UUID(goal_id))
    if row is None or row.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "goal not found")
    db.delete(row)
    db.commit()


# ---------------------------------------------------------------------------
# study
# ---------------------------------------------------------------------------
@router.get("/study")
def get_study(db: Db, me: Me, lang: str | None = Query(default=None, pattern="^(en|ar)$")):
    return study.study_state(db, me.id, locale=lang or planner.get_profile(db, me.id).locale)


@router.post("/study/subjects", status_code=status.HTTP_201_CREATED)
def create_subject(body: SubjectIn, db: Db, me: Me):
    exists = db.scalars(
        select(StudySubject).where(
            StudySubject.user_id == me.id, StudySubject.name == body.name.strip()
        )
    ).first()
    if exists:
        raise HTTPException(status.HTTP_409_CONFLICT, "that subject already exists")
    row = StudySubject(
        user_id=me.id, name=body.name.strip(), name_ar=body.name_ar, code=body.code,
        exam_date=body.exam_date, weekly_target_minutes=body.weekly_target_minutes,
        notes=body.notes,
    )
    db.add(row)
    db.commit()
    return {"id": str(row.id), "name": row.name}


@router.delete("/study/subjects/{subject_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_subject(subject_id: str, db: Db, me: Me):
    row = db.get(StudySubject, uuid.UUID(subject_id))
    if row is None or row.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "subject not found")
    db.delete(row)
    db.commit()


@router.post("/study/subjects/{subject_id}/topics", status_code=status.HTTP_201_CREATED)
def create_topic(subject_id: str, body: TopicIn, db: Db, me: Me):
    subject = db.get(StudySubject, uuid.UUID(subject_id))
    if subject is None or subject.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "subject not found")
    row = StudyTopic(
        user_id=me.id, subject_id=subject.id, name=body.name.strip(), notes=body.notes
    )
    db.add(row)
    db.commit()
    return {"id": str(row.id), "name": row.name, "due": True}


@router.get("/study/subjects/{subject_id}/topics")
def list_topics(subject_id: str, db: Db, me: Me):
    subject = db.get(StudySubject, uuid.UUID(subject_id))
    if subject is None or subject.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "subject not found")
    rows = db.scalars(
        select(StudyTopic).where(StudyTopic.subject_id == subject.id)
        .order_by(StudyTopic.name)
    ).all()
    return {
        "subject": {"id": str(subject.id), "name": subject.name},
        "topics": [
            {
                "id": str(t.id), "name": t.name, "notes": t.notes,
                "confidence": t.confidence, "reps": t.reps, "lapses": t.lapses,
                "ease": float(t.ease), "interval_days": t.interval_days,
                "next_review_on": t.next_review_on.isoformat() if t.next_review_on else None,
                "last_reviewed_at": t.last_reviewed_at.isoformat()
                if t.last_reviewed_at else None,
                "status": t.status,
            }
            for t in rows
        ],
    }


@router.delete("/study/topics/{topic_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_topic(topic_id: str, db: Db, me: Me):
    row = db.get(StudyTopic, uuid.UUID(topic_id))
    if row is None or row.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "topic not found")
    db.delete(row)
    db.commit()


@router.post("/study/topics/{topic_id}/review")
def review_topic(topic_id: str, body: ReviewIn, db: Db, me: Me):
    """Record one review. The next date is computed, not chosen."""
    row = db.get(StudyTopic, uuid.UUID(topic_id))
    if row is None or row.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "topic not found")
    result = study.record_review(
        db, user_id=me.id, topic=row, recall=body.recall, minutes=body.minutes,
        score_pct=body.score_pct, note=body.note,
    )
    db.commit()
    return result


@router.get("/study/sessions")
def list_sessions(db: Db, me: Me, days: int = Query(default=30, ge=1, le=365)):
    since = datetime.now(timezone.utc).date() - timedelta(days=days)
    rows = db.scalars(
        select(StudySession).where(
            StudySession.user_id == me.id, StudySession.studied_on >= since
        ).order_by(StudySession.studied_on)
    ).all()
    by_day: dict[str, int] = {}
    for r in rows:
        key = r.studied_on.isoformat()
        by_day[key] = by_day.get(key, 0) + (r.minutes or 0)
    return {
        "days": days,
        "series": [{"x": k, "y": v} for k, v in sorted(by_day.items())],
        "total_minutes": sum(by_day.values()),
        "sessions": len(rows),
        "data_quality": "actual",
    }


# ---------------------------------------------------------------------------
# money
# ---------------------------------------------------------------------------
@router.get("/money")
def get_money(db: Db, me: Me, lang: str | None = Query(default=None, pattern="^(en|ar)$")):
    money_engine.roll_due_commitments(db, me.id)
    state = money_engine.money_state(
        db, me.id, locale=lang or planner.get_profile(db, me.id).locale
    )
    db.commit()
    return state


@router.get("/money/expenses")
def list_expenses(db: Db, me: Me, days: int = Query(default=60, ge=1, le=366)):
    since = datetime.now(timezone.utc).date() - timedelta(days=days)
    rows = db.scalars(
        select(PersonalExpense).where(
            PersonalExpense.user_id == me.id, PersonalExpense.occurred_on >= since
        ).order_by(PersonalExpense.occurred_on.desc())
    ).all()
    return {
        "expenses": [
            {
                "id": str(e.id), "occurred_on": e.occurred_on.isoformat(),
                "amount_qar": float(e.amount_qar), "category": e.category,
                "note": e.note, "method": e.method,
            }
            for e in rows
        ],
        "count": len(rows),
    }


@router.post("/money/expenses", status_code=status.HTTP_201_CREATED)
def create_expense(body: ExpenseIn, db: Db, me: Me):
    row = PersonalExpense(
        user_id=me.id, amount_qar=body.amount_qar, category=body.category.strip().lower(),
        occurred_on=body.occurred_on or datetime.now(timezone.utc).date(),
        note=body.note, method=body.method,
    )
    db.add(row)
    db.commit()
    return {"id": str(row.id), "amount_qar": float(row.amount_qar)}


@router.delete("/money/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(expense_id: str, db: Db, me: Me):
    row = db.get(PersonalExpense, uuid.UUID(expense_id))
    if row is None or row.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "expense not found")
    db.delete(row)
    db.commit()


@router.get("/money/commitments")
def list_commitments(db: Db, me: Me):
    rows = db.scalars(
        select(RecurringCommitment).where(RecurringCommitment.user_id == me.id)
        .order_by(RecurringCommitment.next_due_on)
    ).all()
    return {
        "commitments": [
            {
                "id": str(c.id), "name": c.name, "amount_qar": float(c.amount_qar),
                "cadence": c.cadence, "category": c.category,
                "next_due_on": c.next_due_on.isoformat(), "auto_pay": c.auto_pay,
                "active": c.active, "note": c.note,
            }
            for c in rows
        ]
    }


@router.post("/money/commitments", status_code=status.HTTP_201_CREATED)
def create_commitment(body: CommitmentIn, db: Db, me: Me):
    row = RecurringCommitment(
        user_id=me.id, name=body.name.strip(), amount_qar=body.amount_qar,
        cadence=body.cadence, category=body.category, next_due_on=body.next_due_on,
        auto_pay=body.auto_pay, note=body.note,
    )
    db.add(row)
    db.commit()
    return {"id": str(row.id), "name": row.name}


@router.post("/money/commitments/{commitment_id}/paid")
def mark_paid(commitment_id: str, db: Db, me: Me):
    """Record that you paid it, and move it to its next date."""
    c = db.get(RecurringCommitment, uuid.UUID(commitment_id))
    if c is None or c.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "commitment not found")
    db.add(
        PersonalExpense(
            user_id=me.id, occurred_on=datetime.now(timezone.utc).date(),
            amount_qar=c.amount_qar, category=c.category,
            note=f"{c.name} (marked paid)", commitment_id=c.id,
        )
    )
    c.next_due_on = money_engine.advance(c.next_due_on, c.cadence)
    db.commit()
    return {"id": str(c.id), "next_due_on": c.next_due_on.isoformat()}


@router.delete("/money/commitments/{commitment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_commitment(commitment_id: str, db: Db, me: Me):
    row = db.get(RecurringCommitment, uuid.UUID(commitment_id))
    if row is None or row.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "commitment not found")
    db.delete(row)
    db.commit()


# ---------------------------------------------------------------------------
# business bridge
# ---------------------------------------------------------------------------
@router.get("/business")
def get_business(db: Db, me: Me,
                 lang: str | None = Query(default=None, pattern="^(en|ar)$")):
    lang = lang or planner.get_profile(db, me.id).locale or "en"
    if me.business_id is None:
        return {"configured": False, "data_quality": "unavailable",
                "note": ("هذا الحساب غير مرتبط بأي عمل." if lang == "ar"
                         else "This account is not attached to a business.")}
    snap = business_bridge.business_snapshot(db, me.business_id, locale=lang)
    snap["configured"] = True
    return snap


# ---------------------------------------------------------------------------
# the team
# ---------------------------------------------------------------------------
@router.get("/team")
def get_team(db: Db, me: Me):
    _ensure_installed(db, me)
    rows = {
        a.slug: a for a in db.scalars(
            select(PersonalAgent).where(PersonalAgent.user_id == me.id)
        ).all()
    }
    out = []
    for d in TEAM:
        row = rows.get(d.slug)
        out.append(
            {
                "slug": d.slug, "name": d.name, "name_ar": d.name_ar, "area": d.area,
                "role_title": d.role_title, "role_title_ar": d.role_title_ar,
                "does": d.does, "does_ar": ARABIC[d.slug]["does"],
                "runs_when": d.runs_when, "runs_when_ar": ARABIC[d.slug]["runs_when"],
                "tools": [
                    {
                        "key": t,
                        "what": KNOWN_TOOLS.get(t, ""),
                        "what_ar": KNOWN_TOOLS_AR.get(t, ""),
                    }
                    for t in d.tools
                ],
                "needs_provider_for": (
                    "writing the draft" if d.slug == "admin-assistant"
                    else "explaining and quizzing" if d.slug == "tutor" else "the wording only"
                ),
                "needs_provider_for_ar": ARABIC[d.slug]["needs_provider_for"],
                "enabled": row.enabled if row else True,
                "status": row.status if row else "idle",
                "runs_total": row.runs_total if row else 0,
                "cost_total_qar": float(row.cost_total_qar) if row else 0.0,
                "last_run_at": row.last_run_at.isoformat() if row and row.last_run_at else None,
            }
        )
    return {"team": out, "count": len(out)}


@router.patch("/team/{slug}")
def patch_agent(slug: str, body: AgentPatch, request: Request, db: Db, me: Me):
    row = db.scalars(
        select(PersonalAgent).where(
            PersonalAgent.user_id == me.id, PersonalAgent.slug == slug
        )
    ).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "agent not found")
    data = body.model_dump(exclude_unset=True)
    before = {"enabled": row.enabled, "status": row.status}
    for k, v in data.items():
        setattr(row, k, v)
    audit(db, action="personal.agent_updated", business_id=me.business_id,
          actor_type="user", actor_id=me.email, entity="personal_agent",
          entity_id=slug, before=before, after=data, request=request)
    db.commit()
    return {"slug": slug, "enabled": row.enabled, "status": row.status}


@router.post("/team/{slug}/run")
async def run_personal_agent(slug: str, body: RunIn, request: Request, db: Db, me: Me):
    _ensure_installed(db, me)
    if slug not in TEAM_BY_SLUG:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"no personal agent '{slug}'")
    try:
        result = await run_agent(
            db, user=me, slug=slug, request=body.request, payload=body.payload,
            business_id=me.business_id, narrate=body.narrate, locale=body.locale,
        )
    except AgentPaused as exc:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from None
    except PersonalAgentError as exc:
        db.rollback()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from None
    audit(db, action="personal.agent_run", business_id=me.business_id, actor_type="user",
          actor_id=me.email, entity="personal_agent", entity_id=slug,
          after={"cost_qar": result["cost_qar"], "simulated": result["simulated"]},
          request=request)
    db.commit()
    return result


@router.get("/runs")
def list_runs(db: Db, me: Me, limit: int = Query(default=30, le=100), slug: str | None = None):
    stmt = select(PersonalAgentRun).where(PersonalAgentRun.user_id == me.id)
    if slug:
        stmt = stmt.where(PersonalAgentRun.agent_slug == slug)
    rows = db.scalars(stmt.order_by(PersonalAgentRun.created_at.desc()).limit(limit)).all()
    return {
        "runs": [
            {
                "id": str(r.id), "agent_slug": r.agent_slug, "status": r.status,
                "simulated": r.simulated, "provider": r.provider, "model": r.model,
                "summary": (r.output or {}).get("summary", ""),
                "cost_qar": float(r.cost_qar or 0), "latency_ms": r.latency_ms,
                "error": r.error, "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.get("/runs/{run_id}")
def get_run(run_id: str, db: Db, me: Me):
    row = db.get(PersonalAgentRun, uuid.UUID(run_id))
    if row is None or row.user_id != me.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "run not found")
    return {
        "id": str(row.id), "agent_slug": row.agent_slug, "status": row.status,
        "simulated": row.simulated, "provider": row.provider, "model": row.model,
        "input": row.input, "output": row.output, "computed": row.computed,
        "cost_qar": float(row.cost_qar or 0), "tokens_in": row.tokens_in,
        "tokens_out": row.tokens_out, "latency_ms": row.latency_ms,
        "error": row.error, "created_at": row.created_at.isoformat(),
    }


# ---------------------------------------------------------------------------
# profile + setup
# ---------------------------------------------------------------------------
@router.get("/profile")
def get_profile(db: Db, me: Me):
    p = planner.get_profile(db, me.id)
    db.commit()
    return {
        "display_name": p.display_name, "timezone": p.timezone, "locale": p.locale,
        "day_start": p.day_start, "day_end": p.day_end,
        "deep_work_start": p.deep_work_start, "deep_work_end": p.deep_work_end,
        "focus_block_minutes": p.focus_block_minutes, "break_minutes": p.break_minutes,
        "study_minutes_target": p.study_minutes_target, "rest_days": p.rest_days,
        "monthly_budget_qar": float(p.monthly_budget_qar) if p.monthly_budget_qar else None,
        "weekday_names": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    }


@router.put("/profile")
def put_profile(body: ProfileIn, db: Db, me: Me):
    p = planner.get_profile(db, me.id)
    data = body.model_dump(exclude_unset=True)
    if "rest_days" in data and data["rest_days"] is not None:
        if any(d < 0 or d > 6 for d in data["rest_days"]):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "rest days are 0 (Mon) to 6 (Sun)")
    for k, v in data.items():
        setattr(p, k, v)
    db.commit()
    return get_profile(db, me)


@router.post("/setup")
def setup(db: Db, me: Me, with_examples: bool = Query(default=False),
          lang: str | None = Query(default=None, pattern="^(en|ar)$")):
    """Install the team, and optionally a small set of clearly-labelled examples.

    The examples are written in ``lang`` — the language on your profile unless
    you ask for another — because they are the system's words, not yours.
    """
    res = install_mod.install(db, me)
    if with_examples:
        res["starter"] = install_mod.starter_content(db, me, locale=lang)
    db.commit()
    return res
