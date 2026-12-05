"""Personal money: what has gone out this month, and what is about to.

Every figure here is a sum over rows you entered. Where something is a
projection rather than a measurement it is labelled ``estimate`` and the
method is stated. Where there is no budget set, the answer is
``unavailable`` — not zero, and not a guess at what your budget should be.
"""
from __future__ import annotations

import calendar
import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import PersonalExpense, PersonalProfile, RecurringCommitment

CADENCE_DAYS = {"weekly": 7, "monthly": 30, "quarterly": 91, "yearly": 365}


def advance(d: date, cadence: str) -> date:
    """The next occurrence after ``d``. Month arithmetic clamps to the last day,
    so the 31st of a 30-day month does not silently skip a cycle."""
    if cadence == "weekly":
        return d + timedelta(days=7)
    if cadence == "yearly":
        try:
            return d.replace(year=d.year + 1)
        except ValueError:          # 29 February
            return d.replace(year=d.year + 1, day=28)
    step = 3 if cadence == "quarterly" else 1
    month = d.month - 1 + step
    year = d.year + month // 12
    month = month % 12 + 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def roll_due_commitments(db: Session, user_id: uuid.UUID, *, today: date | None = None) -> list[dict]:
    """Move any commitment whose date has passed to its next occurrence, and
    record the payment that must have happened. Only ``auto_pay`` entries are
    rolled automatically: anything you pay by hand stays due until you say so,
    because the system cannot know whether you actually paid it."""
    today = today or datetime.now(timezone.utc).date()
    rolled = []
    rows = db.scalars(
        select(RecurringCommitment).where(
            RecurringCommitment.user_id == user_id,
            RecurringCommitment.active.is_(True),
            RecurringCommitment.auto_pay.is_(True),
            RecurringCommitment.next_due_on < today,
        )
    ).all()
    for c in rows:
        while c.next_due_on < today:
            db.add(
                PersonalExpense(
                    user_id=user_id, occurred_on=c.next_due_on,
                    amount_qar=c.amount_qar, category=c.category,
                    note=f"{c.name} (automatic payment)", method="auto",
                    commitment_id=c.id,
                )
            )
            rolled.append({"name": c.name, "charged_on": c.next_due_on.isoformat(),
                           "amount_qar": float(c.amount_qar)})
            c.next_due_on = advance(c.next_due_on, c.cadence)
    if rolled:
        db.flush()
    return rolled


def _ar(locale: str | None) -> bool:
    """Arabic is chosen by the caller; the numbers above it never change."""
    return (locale or "en").lower().startswith("ar")


def money_state(db: Session, user_id: uuid.UUID, *, locale: str = "en", today: date | None = None,
                horizon_days: int = 14) -> dict:
    today = today or datetime.now(timezone.utc).date()
    month_start = today.replace(day=1)
    days_in_month = calendar.monthrange(today.year, today.month)[1]
    day_of_month = today.day

    profile = db.scalars(
        select(PersonalProfile).where(PersonalProfile.user_id == user_id)
    ).first()
    budget = float(profile.monthly_budget_qar) if profile and profile.monthly_budget_qar else None

    spent = float(db.scalar(
        select(func.coalesce(func.sum(PersonalExpense.amount_qar), 0)).where(
            PersonalExpense.user_id == user_id,
            PersonalExpense.occurred_on >= month_start,
            PersonalExpense.occurred_on <= today,
        )
    ) or 0)

    prev_start = (month_start - timedelta(days=1)).replace(day=1)
    prev_end = month_start - timedelta(days=1)
    prev_same_point = min(day_of_month, prev_end.day)
    prev_spent = float(db.scalar(
        select(func.coalesce(func.sum(PersonalExpense.amount_qar), 0)).where(
            PersonalExpense.user_id == user_id,
            PersonalExpense.occurred_on >= prev_start,
            PersonalExpense.occurred_on <= prev_start.replace(day=prev_same_point),
        )
    ) or 0)

    by_cat_rows = db.execute(
        select(PersonalExpense.category, func.sum(PersonalExpense.amount_qar))
        .where(
            PersonalExpense.user_id == user_id,
            PersonalExpense.occurred_on >= month_start,
            PersonalExpense.occurred_on <= today,
        )
        .group_by(PersonalExpense.category)
        .order_by(func.sum(PersonalExpense.amount_qar).desc())
    ).all()
    by_category = [{"category": c, "amount_qar": round(float(a), 2)} for c, a in by_cat_rows]

    commitments = db.scalars(
        select(RecurringCommitment).where(
            RecurringCommitment.user_id == user_id,
            RecurringCommitment.active.is_(True),
        ).order_by(RecurringCommitment.next_due_on)
    ).all()
    horizon = today + timedelta(days=horizon_days)
    due_soon, overdue = [], []
    for c in commitments:
        row = {
            "commitment_id": str(c.id), "name": c.name,
            "amount_qar": float(c.amount_qar), "category": c.category,
            "cadence": c.cadence, "due_on": c.next_due_on.isoformat(),
            "days_away": (c.next_due_on - today).days, "auto_pay": c.auto_pay,
        }
        if c.next_due_on < today:
            overdue.append(row)
        elif c.next_due_on <= horizon:
            due_soon.append(row)

    monthly_commitment_load = sum(
        float(c.amount_qar) * (30.0 / CADENCE_DAYS.get(c.cadence, 30)) for c in commitments
    )

    daily_rate = spent / day_of_month if day_of_month else 0.0
    projected = round(daily_rate * days_in_month, 2)

    return {
        "today": today.isoformat(),
        "currency": "QAR",
        "month_to_date_qar": round(spent, 2),
        "same_point_last_month_qar": round(prev_spent, 2),
        "change_vs_last_month_pct": (
            round(100 * (spent - prev_spent) / prev_spent, 1) if prev_spent else None
        ),
        "budget_qar": budget,
        "budget_remaining_qar": round(budget - spent, 2) if budget is not None else None,
        "budget_used_pct": round(100 * spent / budget, 1) if budget else None,
        "budget_data_quality": "actual" if budget is not None else "unavailable",
        "projected_month_end_qar": projected,
        "projection_data_quality": "estimate",
        "projection_method": (
            f"{round(daily_rate, 2)} ريال يومياً حتى الآن هذا الشهر، على مدى "
            f"{days_in_month} يوماً. يفترض أن بقية الشهر تشبه ما مضى منه."
            if _ar(locale) else
            f"{round(daily_rate, 2)} QAR a day so far this month, over {days_in_month} days. "
            f"It assumes the rest of the month looks like the part you have had."
        ),
        "by_category": by_category,
        "biggest_category": by_category[0] if by_category else None,
        "commitments_total_monthly_qar": round(monthly_commitment_load, 2),
        "due_soon": due_soon,
        "overdue": overdue,
        "due_soon_total_qar": round(sum(d["amount_qar"] for d in due_soon), 2),
        "data_quality": "actual",
        "note": (
            "المجاميع هي حاصل جمع المصروفات التي سجّلتها. لا شيء يُستورد من بنك: "
            "ما لم يُدخَل هنا لا يُحسب."
            if _ar(locale) else
            "Totals are sums of the expenses you recorded. Nothing is imported from a "
            "bank: if it is not entered here, it is not counted."
        ),
    }
