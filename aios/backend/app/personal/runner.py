"""Runs one personal agent.

The order matters and is the whole design:

1. **Compute.** The agent's deterministic function runs first and produces real
   facts from the owner's rows. This step never fails for want of a key, never
   costs anything, and is what the UI renders.
2. **Narrate.** If an AI provider is configured, it is given those facts and
   asked for the envelope. If not, a composed narration is written from the
   same facts and flagged ``simulated``.
3. **Account.** The run, its tokens, its cost and its outcome are recorded.

So an agent can be useful with no credentials, and the difference between
"computed" and "written" is always visible.
"""
from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import budget, events
from ..agents.contract import validate_envelope
from ..config import get_settings
from ..llm.base import LLMError, extract_json
from ..llm.pricing import cost_qar
from ..llm.registry import get_provider, model_for
from ..models import PersonalAgent, PersonalAgentRun, PersonalTask, User
from . import brief as brief_engine
from . import business as business_bridge
from . import money as money_engine
from . import planner, study
from . import tasks as task_engine
from .prompts import build_system, build_user
from .team import FORBIDDEN_FOR_PERSONAL_AGENTS, TEAM_BY_SLUG, PersonalAgentDef


class PersonalAgentError(RuntimeError):
    pass


class AgentPaused(PersonalAgentError):
    pass


def _profile_dict(p) -> dict:
    return {
        "timezone": p.timezone, "day_start": p.day_start, "day_end": p.day_end,
        "deep_work": f"{p.deep_work_start}-{p.deep_work_end}",
        "focus_block_minutes": p.focus_block_minutes,
        "study_minutes_target": p.study_minutes_target,
        "rest_days_weekday_numbers": p.rest_days,
        "locale": p.locale,
    }


# ---------------------------------------------------------------------------
# What each agent computes. One function each, no exceptions: an agent with no
# deterministic work has nothing to be honest about.
# ---------------------------------------------------------------------------
def compute(
    db: Session, *, slug: str, user_id: uuid.UUID, business_id: uuid.UUID | None,
    payload: dict | None = None, locale: str = "en",
) -> dict:
    payload = payload or {}

    if slug == "chief-of-staff":
        return brief_engine.assemble(
            db, user_id=user_id, business_id=business_id, locale=locale
        )

    if slug == "day-planner":
        st = study.study_state(db, user_id, locale=locale)
        plan = planner.build_plan(
            db, user_id, study_minutes_due=st["due_minutes"], locale=locale
        )
        planner.save_plan(db, user_id, plan)
        return plan

    if slug == "task-keeper":
        return task_engine.triage(db, user_id)

    if slug == "week-planner":
        return {
            "week": planner.build_week(db, user_id),
            "tasks": task_engine.triage(db, user_id),
            "study": study.study_state(db, user_id, locale=locale),
            "money": money_engine.money_state(db, user_id, locale=locale),
        }

    if slug == "study-coach":
        return study.study_state(db, user_id, locale=locale)

    if slug == "tutor":
        topic_id = payload.get("topic_id")
        if not topic_id:
            raise PersonalAgentError("the Tutor needs a 'topic_id' to work on")
        from ..models import StudySubject, StudyTopic

        topic = db.get(StudyTopic, uuid.UUID(str(topic_id)))
        if topic is None or topic.user_id != user_id:
            raise PersonalAgentError("that topic does not exist")
        subject = db.get(StudySubject, topic.subject_id)
        siblings = db.scalars(
            select(StudyTopic).where(StudyTopic.subject_id == topic.subject_id)
        ).all()
        return {
            "mode": payload.get("mode", "explain"),
            "level": payload.get("level", "clear and practical"),
            "language": payload.get("language", "en"),
            "answers": payload.get("answers"),
            "topic": {
                "topic_id": str(topic.id), "name": topic.name, "notes": topic.notes,
                "confidence": topic.confidence, "lapses": topic.lapses,
                "reps": topic.reps,
                "last_reviewed_at": topic.last_reviewed_at.isoformat()
                if topic.last_reviewed_at else None,
                "notes_present": bool(topic.notes and topic.notes.strip()),
            },
            "subject": {
                "name": subject.name if subject else None,
                "exam_date": subject.exam_date.isoformat()
                if subject and subject.exam_date else None,
            },
            "related_topics": [t.name for t in siblings if t.id != topic.id][:12],
        }

    if slug == "business-manager":
        if business_id is None:
            return {"error": "no business is configured for this account",
                    "data_quality": "unavailable"}
        snap = business_bridge.business_snapshot(db, business_id)
        snap["tasks_created"] = business_bridge.flags_to_tasks(
            db, user_id=user_id, business_id=business_id, snapshot=snap
        )
        return snap

    if slug == "money-keeper":
        money_engine.roll_due_commitments(db, user_id)
        return money_engine.money_state(db, user_id, locale=locale)

    if slug == "admin-assistant":
        task_id = payload.get("task_id")
        context = {}
        if task_id:
            t = db.get(PersonalTask, uuid.UUID(str(task_id)))
            if t is not None and t.user_id == user_id:
                context = {"title": t.title, "notes": t.notes, "area": t.area,
                           "due_at": t.due_at.isoformat() if t.due_at else None}
        return {
            "kind": payload.get("kind", "message"),
            "language": payload.get("language", "en"),
            "recipient": payload.get("recipient"),
            "intent": payload.get("intent") or payload.get("request") or "",
            "task": context,
            "constraint": "Draft only. Sending needs the owner's approval.",
        }

    if slug == "routine-keeper":
        created = task_engine.roll_recurring(db, user_id)
        report = task_engine.routines_report(db, user_id)
        report["rolled_forward"] = created
        report["week"] = planner.build_week(db, user_id)
        return report

    raise PersonalAgentError(f"unknown personal agent '{slug}'")


# ---------------------------------------------------------------------------
# Offline narration — composed from the computed facts, never invented.
# ---------------------------------------------------------------------------
def offline_envelope(agent: PersonalAgentDef, computed: dict, locale: str = "en") -> dict:
    ar = (locale or "en").lower().startswith("ar")
    summary = _offline_summary(agent, computed, locale)
    return {
        "summary": summary,
        "confidence": 0.0,
        "findings": [],
        "recommendations": [],
        "approval_requests": [],
        "delegations": [],
        "metrics_observed": [],
        "data_gaps": [
            (
                "لم يُضبط أي مفتاح لمزوّد ذكاء اصطناعي، فلم يكتب أي نموذج لغوي شيئاً "
                "هنا. الأرقام محسوبة من بياناتك، والجمل مركّبة من الأرقام نفسها."
            )
            if ar else
            "No AI provider key is configured, so nothing here was written by a "
            "language model. The figures are computed from your own data; the "
            "sentences are composed from those same figures."
        ],
        "artifact": {"engine": "offline-deterministic", "computed": computed},
    }


def _offline_summary(agent: PersonalAgentDef, c: dict, locale: str = "en") -> str:
    if (locale or "en").lower().startswith("ar"):
        return _offline_summary_ar(agent, c)
    slug = agent.slug
    if slug == "chief-of-staff":
        return brief_engine.narrate(c)
    if slug == "day-planner":
        s = c.get("stats", {})
        return (
            f"{s.get('tasks_scheduled', 0)} task(s) are scheduled over "
            f"{s.get('planned_minutes', 0)} minutes, around {s.get('committed_minutes', 0)} "
            f"minutes of fixed commitments. {s.get('free_minutes_left', 0)} minutes stay free. "
            + (
                f"About {s.get('overflow_minutes')} minutes will not be finished today: "
                f"{s.get('tasks_unscheduled')} task(s) have no slot and "
                f"{s.get('tasks_started_not_finished', 0)} are only started."
                if s.get("overflow_minutes") else "Everything open fits in the day."
            )
        )
    if slug == "task-keeper":
        return (
            f"{c.get('open_total', 0)} open task(s): {len(c.get('inbox', []))} waiting in the "
            f"inbox, {len(c.get('overdue', []))} overdue, {len(c.get('stale', []))} gone stale, "
            f"{len(c.get('oversized', []))} too big to be one task, "
            f"{len(c.get('blocked', []))} blocked."
        )
    if slug == "week-planner":
        w = c.get("week", {})
        return (
            f"The week to {w.get('end')} is {w.get('load_pct')}% booked "
            f"({w.get('booked_minutes')} of {w.get('capacity_minutes')} minutes), with "
            f"{w.get('overdue_count', 0)} item(s) already overdue and "
            f"{len(w.get('goals_adrift', []))} goal(s) carrying no tasks at all."
        )
    if slug == "study-coach":
        return (
            f"{c.get('due_count', 0)} topic(s) are due for revision, about "
            f"{c.get('due_minutes', 0)} minutes. {c.get('minutes_this_week', 0)} of "
            f"{c.get('weekly_target_minutes', 0)} target minutes are done this week. "
            f"Current streak: {c.get('study_streak_days', 0)} day(s)."
        )
    if slug == "tutor":
        t = c.get("topic", {})
        if t.get("notes_present"):
            return (
                f"No language model is configured, so '{t.get('name')}' cannot be explained "
                f"or quizzed here. Your own notes on it are in the artifact, and the recall "
                f"rating you give still moves the review date."
            )
        return (
            f"No language model is configured and there are no notes stored for "
            f"'{t.get('name')}', so there is nothing to teach from. Add notes to the topic, "
            f"or set a provider key."
        )
    if slug == "business-manager":
        if c.get("error"):
            return f"The business could not be read: {c['error']}"
        comp = c.get("competitive", {})
        return (
            f"Elegant Baby has {c.get('flag_count', 0)} flag(s) from its own health check, "
            f"{len(c.get('approvals_waiting', []))} approval(s) waiting on you"
            + (
                f", and sits {comp.get('gap')} points behind {comp.get('leader_name')} "
                f"on the competitive score"
                if comp.get("gap") is not None else ""
            )
            + f". {len(c.get('tasks_created', []))} were added to your inbox."
        )
    if slug == "money-keeper":
        bits = [f"QAR {c.get('month_to_date_qar', 0):,.2f} spent this month"]
        if c.get("budget_qar"):
            bits.append(f"{c.get('budget_used_pct')}% of the budget")
        else:
            bits.append("no monthly budget is set, so there is nothing to measure it against")
        if c.get("due_soon"):
            bits.append(
                f"QAR {c.get('due_soon_total_qar', 0):,.2f} due within two weeks"
            )
        if c.get("overdue"):
            bits.append(f"{len(c['overdue'])} payment(s) overdue")
        return "; ".join(bits) + "."
    if slug == "admin-assistant":
        return (
            "No language model is configured, so no draft was written. Drafting is the one "
            "job here that genuinely needs one — set a provider key and ask again."
        )
    if slug == "routine-keeper":
        return (
            f"{c.get('count', 0)} routine(s) on record, {len(c.get('lapsed', []))} lapsed, "
            f"{len(c.get('rolled_forward', []))} rolled forward to their next date."
        )
    return "Computed. No language model was called."


# ---------------------------------------------------------------------------
# Execution
# ---------------------------------------------------------------------------
async def run_agent(
    db: Session,
    *,
    user: User,
    slug: str,
    request: str = "",
    payload: dict | None = None,
    business_id: uuid.UUID | None = None,
    narrate: bool = True,
    locale: str | None = None,
) -> dict:
    definition = TEAM_BY_SLUG.get(slug)
    if definition is None:
        raise PersonalAgentError(f"unknown personal agent '{slug}'")
    # Checked before anything else, exactly as the company does it, so a
    # forbidden capability can never be reached through a prompt.
    forbidden = set(definition.tools) & FORBIDDEN_FOR_PERSONAL_AGENTS
    if forbidden:
        raise PersonalAgentError(f"'{slug}' holds forbidden tool(s): {sorted(forbidden)}")

    s = get_settings()
    if s.emergency_stop:
        raise PersonalAgentError("emergency stop is engaged; nothing runs")

    row = db.scalars(
        select(PersonalAgent).where(
            PersonalAgent.user_id == user.id, PersonalAgent.slug == slug
        )
    ).first()
    if row is None:
        raise PersonalAgentError(f"'{slug}' is not installed for this account")
    if not row.enabled:
        raise AgentPaused(f"{row.name} is disabled")
    if row.status == "paused":
        raise AgentPaused(f"{row.name} is paused")

    business_id = business_id or user.business_id
    started = time.monotonic()
    run = PersonalAgentRun(
        user_id=user.id, agent_slug=slug, status="running",
        input={"request": request, "payload": payload or {}},
    )
    db.add(run)
    row.status = "working"
    db.flush()

    # The language is the one asked for, else the one on your profile. It
    # decides the wording only: the computed facts are identical either way.
    lang = (locale or planner.get_profile(db, user.id).locale or "en").lower()

    try:
        computed = compute(
            db, slug=slug, user_id=user.id, business_id=business_id, payload=payload,
            locale=lang,
        )
    except PersonalAgentError:
        row.status = "failed"
        row.runs_failed += 1
        run.status = "failed"
        run.error = "the agent could not compute its inputs"
        run.finished_at = datetime.now(timezone.utc)
        db.flush()
        raise

    provider = get_provider()
    model = model_for(provider.name, definition.model_tier)
    envelope: dict
    simulated = True
    tokens_in = tokens_out = 0
    cost = 0.0
    estimated = False
    error: str | None = None

    if narrate and provider.name != "offline":
        try:
            system = build_system(definition)
            profile = planner.get_profile(db, user.id)
            user_block = build_user(
                definition, request=request, computed=computed,
                profile=_profile_dict(profile),
            )
            result = await provider.complete(
                system=system, user=user_block, model=model,
                temperature=definition.temperature, json_mode=True,
            )
            envelope = validate_envelope(extract_json(result.text))
            tokens_in, tokens_out = result.tokens_in, result.tokens_out
            cost, estimated = cost_qar(provider.name, model, tokens_in, tokens_out)
            simulated = False
        except (LLMError, ValueError) as exc:
            # A provider failure falls back to the computed answer rather than
            # failing the run: the facts are the valuable part.
            error = f"{type(exc).__name__}: {exc}"[:300]
            envelope = offline_envelope(definition, computed, lang)
            envelope["data_gaps"].append(
                f"The AI provider call failed, so this is the computed answer only. {error}"
            )
    else:
        envelope = offline_envelope(definition, computed, lang)

    if cost > 0 and business_id is not None:
        budget.record(
            db, business_id=business_id, kind="llm", amount_qar=cost,
            provider=provider.name, model=model, tokens_in=tokens_in,
            tokens_out=tokens_out, agent_slug=slug, estimated=estimated,
            note=f"personal agent {slug}",
        )

    run.status = "completed"
    run.provider = provider.name
    run.model = model
    run.simulated = simulated
    run.output = envelope
    run.computed = computed if len(str(computed)) < 400_000 else {"truncated": True}
    run.tokens_in, run.tokens_out = tokens_in, tokens_out
    run.cost_qar = cost
    run.latency_ms = int((time.monotonic() - started) * 1000)
    run.error = error
    run.finished_at = datetime.now(timezone.utc)

    row.status = "idle"
    row.runs_total += 1
    row.cost_total_qar = float(row.cost_total_qar or 0) + cost
    row.last_run_at = datetime.now(timezone.utc)
    db.flush()

    if business_id is not None:
        events.emit(
            db, business_id=business_id, event_type="personal.agent_completed",
            agent_slug=slug,
            message=f"{row.name} finished: {envelope.get('summary', '')[:220]}",
            data={"simulated": simulated, "cost_qar": cost, "scope": "personal"},
        )

    return {
        "run_id": str(run.id),
        "agent": {"slug": slug, "name": row.name, "name_ar": row.name_ar,
                  "area": definition.area},
        "computed": computed,
        "envelope": envelope,
        "simulated": simulated,
        "provider": provider.name,
        "model": model,
        "cost_qar": cost,
        "cost_estimated": estimated,
        "latency_ms": run.latency_ms,
        "error": error,
    }


def _offline_summary_ar(agent: PersonalAgentDef, c: dict) -> str:
    """The same summaries in Arabic, composed from the same computed facts."""
    slug = agent.slug
    if slug == "chief-of-staff":
        return brief_engine.narrate(c, locale="ar")
    if slug == "day-planner":
        s = c.get("stats", {})
        return (
            f"جُدولت {s.get('tasks_scheduled', 0)} مهمة خلال "
            f"{s.get('planned_minutes', 0)} دقيقة، حول {s.get('committed_minutes', 0)} "
            f"دقيقة من المواعيد الثابتة، ويبقى {s.get('free_minutes_left', 0)} دقيقة حرة. "
            + (
                f"نحو {s.get('overflow_minutes')} دقيقة لن تُنجز اليوم: "
                f"{s.get('tasks_unscheduled')} مهمة بلا وقت، و"
                f"{s.get('tasks_started_not_finished', 0)} مهمة تبدأ فقط."
                if s.get("overflow_minutes") else "كل ما هو مفتوح يتسع في اليوم."
            )
        )
    if slug == "task-keeper":
        return (
            f"{c.get('open_total', 0)} مهمة مفتوحة: {len(c.get('inbox', []))} في صندوق "
            f"الوارد، و{len(c.get('overdue', []))} متأخرة، و{len(c.get('stale', []))} "
            f"راكدة، و{len(c.get('oversized', []))} أكبر من أن تكون مهمة واحدة، و"
            f"{len(c.get('blocked', []))} متوقفة."
        )
    if slug == "week-planner":
        w = c.get("week", {})
        return (
            f"الأسبوع حتى {w.get('end')} محجوز بنسبة {w.get('load_pct')}% "
            f"({w.get('booked_minutes')} من {w.get('capacity_minutes')} دقيقة)، مع "
            f"{w.get('overdue_count', 0)} بنداً متأخراً و"
            f"{len(w.get('goals_adrift', []))} هدفاً بلا أي مهمة."
        )
    if slug == "study-coach":
        return (
            f"{c.get('due_count', 0)} موضوعاً مستحقاً للمراجعة، نحو "
            f"{c.get('due_minutes', 0)} دقيقة. أنجزت {c.get('minutes_this_week', 0)} من "
            f"{c.get('weekly_target_minutes', 0)} دقيقة مستهدفة هذا الأسبوع. "
            f"التتابع الحالي: {c.get('study_streak_days', 0)} يوماً."
        )
    if slug == "tutor":
        t = c.get("topic", {})
        if t.get("notes_present"):
            return (
                f"لا يوجد نموذج لغوي مضبوط، فلا يمكن شرح «{t.get('name')}» أو اختبارك فيه "
                f"هنا. ملاحظاتك عليه موجودة في المرفق، وتقييم استرجاعك ما زال يحرّك "
                f"موعد المراجعة."
            )
        return (
            f"لا يوجد نموذج لغوي مضبوط ولا ملاحظات محفوظة عن «{t.get('name')}»، فلا شيء "
            f"يُدرَّس منه. أضف ملاحظات للموضوع، أو اضبط مفتاح مزوّد."
        )
    if slug == "business-manager":
        if c.get("error"):
            return f"تعذّرت قراءة الأعمال: {c['error']}"
        comp = c.get("competitive", {})
        return (
            f"لدى إيليجانت بيبي {c.get('flag_count', 0)} ملاحظة من فحص صحتها، و"
            f"{len(c.get('approvals_waiting', []))} موافقة تنتظرك"
            + (
                f"، وتتخلف بـ {comp.get('gap')} نقطة عن {comp.get('leader_name')} "
                f"في درجة التنافسية"
                if comp.get("gap") is not None else ""
            )
            + f". أُضيفت {len(c.get('tasks_created', []))} منها إلى صندوق واردك."
        )
    if slug == "money-keeper":
        bits = [f"صُرف {c.get('month_to_date_qar', 0):,.2f} ريال هذا الشهر"]
        if c.get("budget_qar"):
            bits.append(f"{c.get('budget_used_pct')}% من الموازنة")
        else:
            bits.append("لا موازنة شهرية مضبوطة، فلا شيء يُقاس عليه")
        if c.get("due_soon"):
            bits.append(f"{c.get('due_soon_total_qar', 0):,.2f} ريال مستحقة خلال أسبوعين")
        if c.get("overdue"):
            bits.append(f"{len(c['overdue'])} دفعة متأخرة")
        return "؛ ".join(bits) + "."
    if slug == "admin-assistant":
        return (
            "لا يوجد نموذج لغوي مضبوط، فلم تُكتب أي مسودة. الصياغة هي العمل الوحيد هنا "
            "الذي يحتاج نموذجاً فعلاً — اضبط مفتاح مزوّد ثم اطلب مرة أخرى."
        )
    if slug == "routine-keeper":
        return (
            f"{c.get('count', 0)} روتيناً مسجلاً، و{len(c.get('lapsed', []))} متوقفاً، و"
            f"{len(c.get('rolled_forward', []))} رُحّل إلى موعده التالي."
        )
    return "حُسب. لم يُستدعَ أي نموذج لغوي."
