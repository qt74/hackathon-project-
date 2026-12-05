"""Study: what to revise today, and what the record actually says you know.

The schedule is an SM-2 style rule computed in Python. It needs no AI
provider, it is identical every time for the same inputs, and it cannot
invent a review date. The Tutor's explanations are the only part that wants
a language model, and it says so when it does not have one.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import StudySession, StudySubject, StudyTopic

# SM-2 grades. The names are what a person can actually answer honestly.
RECALL_GRADE = {"again": 2, "hard": 3, "good": 4, "easy": 5}
RECALL_CONFIDENCE = {"again": 1, "hard": 2, "good": 4, "easy": 5}
MIN_EASE = 1.3


def next_interval(*, reps: int, ease: float, interval_days: int, recall: str) -> tuple[int, int, float]:
    """Return (reps, interval_days, ease) after one review.

    A lapse resets the interval to one day but only *reduces* ease, so a topic
    you keep failing comes back sooner and sooner — which is the whole point.
    """
    q = RECALL_GRADE.get(recall, 4)
    ease = float(ease or 2.5)
    ease = max(MIN_EASE, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
    if q < 3:
        return 0, 1, ease
    reps = int(reps or 0) + 1
    if reps == 1:
        interval = 1
    elif reps == 2:
        interval = 6
    else:
        interval = max(1, round(float(interval_days or 1) * ease))
    return reps, int(interval), ease


def record_review(
    db: Session, *, user_id: uuid.UUID, topic: StudyTopic, recall: str,
    minutes: int = 0, score_pct: float | None = None, note: str | None = None,
    today: date | None = None,
) -> dict:
    today = today or datetime.now(timezone.utc).date()
    before = {
        "reps": topic.reps, "interval_days": topic.interval_days,
        "ease": float(topic.ease or 2.5), "next_review_on":
            topic.next_review_on.isoformat() if topic.next_review_on else None,
    }
    reps, interval, ease = next_interval(
        reps=topic.reps, ease=float(topic.ease or 2.5),
        interval_days=topic.interval_days, recall=recall,
    )
    if recall == "again":
        topic.lapses = int(topic.lapses or 0) + 1
    topic.reps = reps
    topic.interval_days = interval
    topic.ease = round(ease, 2)
    topic.confidence = RECALL_CONFIDENCE.get(recall, topic.confidence or 0)
    topic.last_reviewed_at = datetime.now(timezone.utc)
    topic.next_review_on = today + timedelta(days=interval)
    topic.status = "learning" if reps < 3 else "review"

    db.add(
        StudySession(
            user_id=user_id, subject_id=topic.subject_id, topic_id=topic.id,
            studied_on=today, minutes=max(0, minutes), recall=recall,
            score_pct=score_pct, note=note,
        )
    )
    db.flush()
    return {
        "topic_id": str(topic.id), "recall": recall, "before": before,
        "after": {
            "reps": topic.reps, "interval_days": topic.interval_days,
            "ease": float(topic.ease), "next_review_on": topic.next_review_on.isoformat(),
            "lapses": topic.lapses,
        },
        "method": "SM-2 style interval, computed locally. No model was involved.",
    }


def due_topics(db: Session, user_id: uuid.UUID, *, today: date | None = None,
               limit: int = 50) -> list[dict]:
    """Everything due today or earlier, hardest-overdue first. A topic that has
    never been reviewed is due."""
    today = today or datetime.now(timezone.utc).date()
    rows = db.scalars(
        select(StudyTopic).where(
            StudyTopic.user_id == user_id,
            StudyTopic.status != "retired",
        )
    ).all()
    subjects = {
        s.id: s for s in db.scalars(
            select(StudySubject).where(StudySubject.user_id == user_id)
        ).all()
    }
    out = []
    for t in rows:
        if t.next_review_on is not None and t.next_review_on > today:
            continue
        overdue_days = (today - t.next_review_on).days if t.next_review_on else None
        subj = subjects.get(t.subject_id)
        out.append(
            {
                "topic_id": str(t.id),
                "subject_id": str(t.subject_id),
                "subject": subj.name if subj else "",
                "exam_date": subj.exam_date.isoformat() if subj and subj.exam_date else None,
                "name": t.name,
                "confidence": t.confidence,
                "lapses": t.lapses,
                "reps": t.reps,
                "never_reviewed": t.last_reviewed_at is None,
                "overdue_days": overdue_days,
                # A rough but consistent estimate so the planner can reserve time.
                "estimate_minutes": 10 if t.reps >= 3 else 15,
            }
        )
    out.sort(
        key=lambda r: (
            -(r["overdue_days"] or 0),
            -r["lapses"],
            r["confidence"],
            r["subject"],
        )
    )
    return out[:limit]


def _ar(locale: str | None) -> bool:
    """Arabic is chosen by the caller; the numbers above it never change."""
    return (locale or "en").lower().startswith("ar")


def study_state(db: Session, user_id: uuid.UUID, *, locale: str = "en",
                today: date | None = None) -> dict:
    today = today or datetime.now(timezone.utc).date()
    subjects = db.scalars(
        select(StudySubject).where(
            StudySubject.user_id == user_id, StudySubject.status == "active"
        ).order_by(StudySubject.name)
    ).all()
    due = due_topics(db, user_id, today=today)
    due_by_subject: dict[str, int] = {}
    for d in due:
        due_by_subject[d["subject_id"]] = due_by_subject.get(d["subject_id"], 0) + 1

    week_start = today - timedelta(days=today.weekday())
    per_subject = []
    for s in subjects:
        minutes = db.scalar(
            select(func.coalesce(func.sum(StudySession.minutes), 0)).where(
                StudySession.user_id == user_id,
                StudySession.subject_id == s.id,
                StudySession.studied_on >= week_start,
            )
        ) or 0
        topics_total = db.scalar(
            select(func.count()).select_from(StudyTopic).where(StudyTopic.subject_id == s.id)
        ) or 0
        weak = db.scalar(
            select(func.count()).select_from(StudyTopic).where(
                StudyTopic.subject_id == s.id, StudyTopic.confidence <= 2
            )
        ) or 0
        days_left = (s.exam_date - today).days if s.exam_date else None
        target = s.weekly_target_minutes or 0
        per_subject.append(
            {
                "subject_id": str(s.id),
                "name": s.name,
                "exam_date": s.exam_date.isoformat() if s.exam_date else None,
                "days_to_exam": days_left,
                "topics": topics_total,
                "topics_shaky": weak,
                "due_now": due_by_subject.get(str(s.id), 0),
                "minutes_this_week": int(minutes),
                "weekly_target_minutes": target,
                "target_met_pct": round(100 * minutes / target, 1) if target else None,
                "data_quality": "actual",
            }
        )

    minutes_week = db.scalar(
        select(func.coalesce(func.sum(StudySession.minutes), 0)).where(
            StudySession.user_id == user_id, StudySession.studied_on >= week_start,
        )
    ) or 0
    streak = _streak(db, user_id, today)

    return {
        "today": today.isoformat(),
        "subjects": per_subject,
        "due_count": len(due),
        "due_minutes": sum(d["estimate_minutes"] for d in due),
        "due": due[:20],
        "minutes_this_week": int(minutes_week),
        "weekly_target_minutes": sum(s["weekly_target_minutes"] for s in per_subject),
        "study_streak_days": streak,
        "shaky_topics": sorted(
            [d for d in due if d["lapses"] > 0 or d["confidence"] <= 2],
            key=lambda d: (-d["lapses"], d["confidence"]),
        )[:10],
        "data_quality": "actual" if subjects else "unavailable",
        "note": (
            (
                "مواعيد المراجعة محسوبة بقاعدة من نوع SM-2 من سجل مراجعاتك أنت. "
                "لم تُولَّد أي مادة أو موضوع أو تاريخ هنا."
                if subjects else
                "لا مواد مسجلة بعد، فلا شيء يُجدول."
            ) if _ar(locale) else (
                "Review dates are computed with an SM-2 style rule from your own review "
                "history. No subject, topic or date here was generated."
                if subjects else
                "No subjects recorded yet, so there is nothing to schedule."
            )
        ),
    }


def _streak(db: Session, user_id: uuid.UUID, today: date) -> int:
    days = db.scalars(
        select(StudySession.studied_on).where(StudySession.user_id == user_id).distinct()
    ).all()
    have = {d for d in days}
    streak = 0
    cursor = today
    # Today not yet studied does not break a streak that ran to yesterday.
    if cursor not in have:
        cursor = cursor - timedelta(days=1)
    while cursor in have:
        streak += 1
        cursor -= timedelta(days=1)
    return streak
