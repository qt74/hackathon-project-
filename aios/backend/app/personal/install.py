"""Install the personal workspace for a user, and optionally give it a
starting shape.

``install`` is idempotent and safe on every boot: it syncs the ten agents by
slug, so editing ``team.py`` and restarting updates them without losing run
history. ``starter_content`` is separate and explicit — it writes example rows
that are clearly labelled as examples, and it never runs on its own.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    PersonalAgent,
    PersonalExpense,
    PersonalGoal,
    PersonalProfile,
    PersonalTask,
    RecurringCommitment,
    StudySubject,
    StudyTopic,
    User,
)
from .team import TEAM


def install(db: Session, user: User) -> dict:
    created = updated = 0
    for a in TEAM:
        row = db.scalars(
            select(PersonalAgent).where(
                PersonalAgent.user_id == user.id, PersonalAgent.slug == a.slug
            )
        ).first()
        fields = dict(
            name=a.name, name_ar=a.name_ar, role_title=a.role_title,
            area=a.area, tools=list(a.tools),
        )
        if row is None:
            db.add(PersonalAgent(user_id=user.id, slug=a.slug, **fields))
            created += 1
        else:
            for k, v in fields.items():
                setattr(row, k, v)
            updated += 1

    profile = db.scalars(
        select(PersonalProfile).where(PersonalProfile.user_id == user.id)
    ).first()
    if profile is None:
        profile = PersonalProfile(
            user_id=user.id,
            display_name=(user.full_name or user.email.split("@")[0]).split()[0],
            locale=user.locale or "en",
        )
        db.add(profile)
    db.flush()
    return {
        "agents_created": created,
        "agents_updated": updated,
        "agents_total": len(TEAM),
        "profile": "created" if profile.created_at else "existing",
    }


def starter_content(db: Session, user: User) -> dict:
    """A small, obviously-labelled starting set so the workspace is not an
    empty shell on day one. Everything written here says it is an example."""
    counts = {"tasks": 0, "goals": 0, "subjects": 0, "topics": 0,
              "commitments": 0, "expenses": 0}
    existing = db.scalar(
        select(func.count()).select_from(PersonalTask).where(PersonalTask.user_id == user.id)
    ) or 0
    if existing:
        return {**counts, "skipped": "the workspace already has tasks"}

    now = datetime.now(timezone.utc)
    today = now.date()

    goal = PersonalGoal(
        user_id=user.id, title="Example goal — replace this with a real one",
        why="Shows how a goal pulls tasks and the weekly review together.",
        area="life", horizon="month", target_date=today + timedelta(days=30),
        measure="Replace with how you will know it is done",
        progress_note="Example row created at setup.",
    )
    db.add(goal)
    db.flush()
    counts["goals"] = 1

    seeds = [
        ("Example — set your hours, rest day and study target", "life", "p1", 10,
         now + timedelta(hours=8), "todo",
         "Open Settings in the personal workspace. The planner is only as good as this."),
        ("Example — add your real tasks and delete these", "life", "p1", 15,
         now + timedelta(days=1), "todo", None),
        ("Example — add a subject and a few topics to study", "study", "p2", 20,
         now + timedelta(days=2), "inbox", None),
        ("Example — enter this month's bills so nothing is missed", "money", "p2", 20,
         now + timedelta(days=3), "inbox", None),
    ]
    for title, area, priority, minutes, due, status, notes in seeds:
        db.add(
            PersonalTask(
                user_id=user.id, title=title, area=area, priority=priority,
                estimate_minutes=minutes, due_at=due, status=status, notes=notes,
                goal_id=goal.id if area == "life" else None,
                source="setup", energy="low",
            )
        )
        counts["tasks"] += 1

    subject = StudySubject(
        user_id=user.id, name="Example subject", code="EX-101",
        exam_date=today + timedelta(days=45), weekly_target_minutes=180,
        notes="Example row created at setup. Rename it or delete it.",
    )
    db.add(subject)
    db.flush()
    counts["subjects"] = 1
    for name in ("Example topic — never reviewed, so it is due today",
                 "Example topic — rename or delete"):
        db.add(
            StudyTopic(
                user_id=user.id, subject_id=subject.id, name=name,
                notes="Add your own notes here; the Tutor teaches from them.",
            )
        )
        counts["topics"] += 1

    db.add(
        RecurringCommitment(
            user_id=user.id, name="Example monthly bill", amount_qar=200,
            cadence="monthly", category="bills",
            next_due_on=today + timedelta(days=9), note="Example row created at setup.",
        )
    )
    counts["commitments"] = 1
    db.add(
        PersonalExpense(
            user_id=user.id, occurred_on=today, amount_qar=45, category="food",
            note="Example expense created at setup — delete it.",
        )
    )
    counts["expenses"] = 1
    db.flush()
    return {**counts, "note": "Every row created here is labelled as an example."}


def install_for_all(db: Session) -> dict:
    out = {"users": 0, "agents_created": 0}
    for u in db.scalars(select(User)).all():
        res = install(db, u)
        out["users"] += 1
        out["agents_created"] += res["agents_created"]
    return out
