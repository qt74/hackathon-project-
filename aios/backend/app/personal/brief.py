"""The morning brief: everything the Chief of Staff reads, in one pass.

The brief is assembled from the deterministic engines — plan, tasks, study,
money, business. The prose at the top is written one of two ways, and it
always says which:

* with an AI provider configured, by the model, from the computed facts only;
* with none, by ``narrate`` below — sentences composed from the same numbers.

The second is templating over your own data, not a model pretending to think,
and it is labelled ``simulated`` so the difference is never hidden.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone

from sqlalchemy.orm import Session

from . import business as business_bridge
from . import money as money_engine
from . import planner, study, tasks as task_engine


def assemble(
    db: Session,
    *,
    user_id: uuid.UUID,
    business_id: uuid.UUID | None = None,
    today: date | None = None,
    include_business: bool = True,
    locale: str | None = None,
) -> dict:
    """Read everything. Writes only the housekeeping that must happen daily:
    recurring tasks rolled forward and automatic payments recorded."""
    profile = planner.get_profile(db, user_id)
    lang = locale or profile.locale or "en"
    tz = planner.tzinfo_for(profile)
    today = today or datetime.now(tz).date()

    rolled_tasks = task_engine.roll_recurring(db, user_id, today=today)
    rolled_bills = money_engine.roll_due_commitments(db, user_id, today=today)

    triage = task_engine.triage(db, user_id, today=today)
    st = study.study_state(db, user_id, today=today, locale=lang)
    mo = money_engine.money_state(db, user_id, today=today, locale=lang)
    plan = planner.build_plan(
        db, user_id, plan_date=today, study_minutes_due=st["due_minutes"], locale=lang
    )
    three = task_engine.top_three(db, user_id, today=today, locale=lang)

    biz = None
    if include_business and business_id is not None:
        try:
            biz = business_bridge.business_snapshot(db, business_id)
        except Exception as exc:                      # pragma: no cover - defensive
            biz = {"error": str(exc)[:200], "data_quality": "unavailable"}

    attention = _attention(triage, st, mo, biz, plan, locale=lang)

    return {
        "date": today.isoformat(),
        "timezone": str(tz),
        "greeting_name": profile.display_name,
        "is_rest_day": plan["is_rest_day"],
        "top_three": three,
        "needs_attention": attention,
        "plan": plan,
        "tasks": triage,
        "study": st,
        "money": mo,
        "business": biz,
        "housekeeping": {
            "recurring_tasks_created": rolled_tasks,
            "automatic_payments_recorded": rolled_bills,
        },
        "data_quality": "actual",
    }


def _attention(triage: dict, st: dict, mo: dict, biz: dict | None, plan: dict,
               locale: str = "en") -> list[dict]:
    """The short list. Every entry is a fact with a number behind it, in the
    language asked for. Both wordings are built from the same values."""
    ar = (locale or "en").lower().startswith("ar")
    out: list[dict] = []

    if triage["overdue"]:
        worst = triage["overdue"][0]
        out.append(
            {
                "severity": "high", "area": "life",
                "statement": (
                    (
                        f"{len(triage['overdue'])} مهمة متأخرة، وأقدمها «{worst['title']}» "
                        f"بـ {worst['overdue_days']} يوماً."
                    ) if ar else (
                        f"{len(triage['overdue'])} task(s) are overdue; the oldest is "
                        f"'{worst['title']}' by {worst['overdue_days']} day(s)."
                    )
                ),
                "evidence": "مواعيد مهامك أنت" if ar else "due dates on your own tasks",
            }
        )
    if mo["overdue"]:
        total = sum(o["amount_qar"] for o in mo["overdue"])
        out.append(
            {
                "severity": "high", "area": "money",
                "statement": (
                    (
                        f"{len(mo['overdue'])} دفعة تجاوزت موعد استحقاقها، بمجموع "
                        f"{total:,.2f} ريال."
                    ) if ar else (
                        f"{len(mo['overdue'])} payment(s) are past their due date, "
                        f"QAR {total:,.2f} in total."
                    )
                ),
                "evidence": (
                    "التزامات متكررة أدخلتها أنت" if ar
                    else "recurring commitments you entered"
                ),
            }
        )
    if mo["due_soon"]:
        out.append(
            {
                "severity": "medium", "area": "money",
                "statement": (
                    (
                        f"{mo['due_soon_total_qar']:,.2f} ريال مستحقة خلال الأسبوعين "
                        f"القادمين على {len(mo['due_soon'])} دفعة."
                    ) if ar else (
                        f"QAR {mo['due_soon_total_qar']:,.2f} is due in the next two weeks "
                        f"across {len(mo['due_soon'])} payment(s)."
                    )
                ),
                "evidence": (
                    "التزامات متكررة أدخلتها أنت" if ar
                    else "recurring commitments you entered"
                ),
            }
        )
    if mo.get("budget_qar") and mo.get("budget_used_pct", 0) >= 85:
        out.append(
            {
                "severity": "medium", "area": "money",
                "statement": (
                    (
                        f"صُرف {mo['budget_used_pct']}% من موازنة هذا الشهر "
                        f"({mo['month_to_date_qar']:,.2f} من {mo['budget_qar']:,.2f} ريال)."
                    ) if ar else (
                        f"{mo['budget_used_pct']}% of this month's budget is spent "
                        f"({mo['month_to_date_qar']:,.2f} of {mo['budget_qar']:,.2f} QAR)."
                    )
                ),
                "evidence": (
                    "مصروفات سُجلت هذا الشهر" if ar else "expenses recorded this month"
                ),
            }
        )

    for s in st["subjects"]:
        if s["days_to_exam"] is not None and 0 <= s["days_to_exam"] <= 14:
            out.append(
                {
                    "severity": "high" if s["days_to_exam"] <= 7 else "medium",
                    "area": "study",
                    "statement": (
                        (
                            f"{s['name']}: {s['days_to_exam']} يوماً حتى الاختبار، و"
                            f"{s['topics_shaky']} موضوعاً غير راسخ في السجل."
                        ) if ar else (
                            f"{s['name']}: {s['days_to_exam']} day(s) to the exam, "
                            f"{s['topics_shaky']} shaky topic(s) on record."
                        )
                    ),
                    "evidence": (
                        "تاريخ الاختبار وتقييمات ثقتك أنت" if ar
                        else "exam date and your own confidence ratings"
                    ),
                }
            )
    if st["due_count"] >= 10:
        out.append(
            {
                "severity": "medium", "area": "study",
                "statement": (
                    (
                        f"{st['due_count']} موضوعاً مستحقاً للمراجعة — نحو "
                        f"{st['due_minutes']} دقيقة."
                    ) if ar else (
                        f"{st['due_count']} topic(s) are due for revision — about "
                        f"{st['due_minutes']} minutes."
                    )
                ),
                "evidence": "جدول التكرار المتباعد" if ar else "spaced-repetition schedule",
            }
        )

    st_ = plan["stats"]
    if st_["overflow_minutes"] > 0:
        parts = []
        if st_["tasks_unscheduled"]:
            parts.append(
                f"{st_['tasks_unscheduled']} مهمة بلا وقت أصلاً" if ar
                else f"{st_['tasks_unscheduled']} task(s) have no slot at all"
            )
        if st_.get("tasks_started_not_finished"):
            parts.append(
                (
                    f"{st_['tasks_started_not_finished']} تبدأ فقط، ويتبقى منها "
                    f"{st_['unfinished_minutes']} دقيقة عمل"
                ) if ar else (
                    f"{st_['tasks_started_not_finished']} are only started, leaving "
                    f"{st_['unfinished_minutes']} minutes of work"
                )
            )
        out.append(
            {
                "severity": "medium", "area": "life",
                "statement": (
                    (
                        f"نحو {st_['overflow_minutes']} دقيقة من العمل لن تُنجز اليوم: "
                        + "؛ ".join(parts) + "."
                    ) if ar else (
                        f"About {st_['overflow_minutes']} minutes of work will not be finished "
                        f"today: " + "; ".join(parts) + "."
                    )
                ),
                "evidence": (
                    "ساعاتك مقابل مهامك المفتوحة وتقديراتها" if ar
                    else "your hours against your open tasks and their estimates"
                ),
            }
        )
    if triage["blocked"]:
        out.append(
            {
                "severity": "medium", "area": "life",
                "statement": (
                    f"{len(triage['blocked'])} مهمة متوقفة تنتظر شيئاً." if ar
                    else f"{len(triage['blocked'])} task(s) are blocked and waiting on something."
                ),
                "evidence": "مهام وسمتها بأنها متوقفة" if ar else "tasks you marked blocked",
            }
        )

    if biz and not biz.get("error"):
        for f in biz.get("high_flags", [])[:3]:
            out.append(
                {
                    "severity": "high", "area": "business",
                    "statement": f.get("statement", ""),
                    "evidence": f.get("evidence", "company health check"),
                }
            )
        waiting = biz.get("approvals_waiting", [])
        if waiting:
            out.append(
                {
                    "severity": "high", "area": "business",
                    "statement": (
                        (
                            f"{len(waiting)} موافقة في الأعمال تنتظرك، وأقدمها انتظرت "
                            f"{max(a['waiting_hours'] for a in waiting):.0f} ساعة."
                        ) if ar else (
                            f"{len(waiting)} business approval(s) are waiting on you; the "
                            f"oldest has waited {max(a['waiting_hours'] for a in waiting):.0f} hours."
                        )
                    ),
                    "evidence": "طابور موافقات الشركة" if ar else "the company's approval queue",
                }
            )

    order = {"high": 0, "medium": 1, "low": 2}
    out.sort(key=lambda r: order.get(r["severity"], 3))
    return out


def narrate(brief: dict, locale: str = "en") -> str:
    """The offline brief: real sentences, every number from the data above.

    This is composition, not generation. It states nothing the computed
    sections do not already contain. Arabic is composed from the same numbers
    by the same rules — not translated afterwards, and never a different set
    of facts.
    """
    if (locale or "en").lower().startswith("ar"):
        return _narrate_ar(brief)
    d = brief
    name = d.get("greeting_name")
    lines: list[str] = []

    opener = f"Good morning{', ' + name if name else ''}."
    if d["is_rest_day"]:
        opener += " Today is a rest day, so only urgent work is planned."
    lines.append(opener)

    stats = d["plan"]["stats"]
    if stats["tasks_scheduled"]:
        lines.append(
            f"The plan holds {stats['tasks_scheduled']} task(s) over "
            f"{stats['planned_minutes']} minutes, with "
            f"{stats['committed_minutes']} minutes already committed and "
            f"{stats['free_minutes_left']} minutes left free."
        )
    else:
        lines.append("Nothing is scheduled for today — the task list is empty or everything is done.")

    if d["top_three"]:
        first = d["top_three"][0]
        lines.append(
            f"Start with '{first['title']}' — {', '.join(first['why'][:2])}."
        )

    if stats["overflow_minutes"] > 0:
        bits = []
        if stats["tasks_unscheduled"]:
            bits.append(f"{stats['tasks_unscheduled']} task(s) have no slot at all")
        if stats.get("tasks_started_not_finished"):
            bits.append(
                f"{stats['tasks_started_not_finished']} big one(s) get a first block but "
                f"not a finish"
            )
        lines.append(
            f"About {stats['overflow_minutes']} minutes of work will not be done today — "
            + " and ".join(bits)
            + ". That is listed rather than quietly dropped."
        )

    st = d["study"]
    if st["due_count"]:
        subj = ", ".join(sorted({t["subject"] for t in st["due"][:4] if t["subject"]}))
        lines.append(
            f"Revision: {st['due_count']} topic(s) due"
            + (f" across {subj}" if subj else "")
            + f", about {st['due_minutes']} minutes."
        )
    nearest = [s for s in st["subjects"] if s["days_to_exam"] is not None]
    if nearest:
        soon = min(nearest, key=lambda s: s["days_to_exam"])
        if soon["days_to_exam"] >= 0:
            lines.append(
                f"{soon['name']} is {soon['days_to_exam']} day(s) away, and you have "
                f"{soon['minutes_this_week']} of {soon['weekly_target_minutes']} target "
                f"minutes in this week."
            )

    mo = d["money"]
    money_bits = []
    if mo["overdue"]:
        money_bits.append(f"{len(mo['overdue'])} payment(s) overdue")
    if mo["due_soon"]:
        money_bits.append(f"QAR {mo['due_soon_total_qar']:,.0f} due within two weeks")
    if mo["budget_qar"]:
        money_bits.append(
            f"{mo['budget_used_pct']}% of the month's budget spent"
        )
    elif mo["month_to_date_qar"]:
        money_bits.append(f"QAR {mo['month_to_date_qar']:,.0f} spent this month")
    if money_bits:
        lines.append("Money: " + "; ".join(money_bits) + ".")

    biz = d.get("business")
    if biz and not biz.get("error"):
        bits = []
        if biz.get("flag_count"):
            bits.append(f"{biz['flag_count']} flag(s) from the business health check")
        if biz.get("approvals_waiting"):
            bits.append(f"{len(biz['approvals_waiting'])} approval(s) waiting on you")
        comp = biz.get("competitive") or {}
        if comp.get("gap") is not None:
            bits.append(
                f"{comp['gap']} points behind {comp.get('leader_name')} on the competitive score"
            )
        if bits:
            lines.append("Elegant Baby: " + "; ".join(bits) + ".")

    lines.append(
        "Written by the offline engine from your own rows — no language model was "
        "called, and nothing above was generated."
    )
    return " ".join(lines)


def _narrate_ar(brief: dict) -> str:
    """The same brief in Arabic, from the same computed numbers."""
    d = brief
    name = d.get("greeting_name")
    lines: list[str] = []

    opener = f"صباح الخير{'، ' + name if name else ''}."
    if d["is_rest_day"]:
        opener += " اليوم يوم راحة، فلم يُجدول سوى العمل العاجل."
    lines.append(opener)

    stats = d["plan"]["stats"]
    if stats["tasks_scheduled"]:
        lines.append(
            f"الخطة تضم {stats['tasks_scheduled']} مهمة خلال "
            f"{stats['planned_minutes']} دقيقة، مع {stats['committed_minutes']} دقيقة "
            f"مرتبطة بمواعيد ثابتة، ويتبقى {stats['free_minutes_left']} دقيقة حرة."
        )
    else:
        lines.append("لا شيء مجدول اليوم — القائمة فارغة أو أن كل شيء أُنجز.")

    if d["top_three"]:
        first = d["top_three"][0]
        lines.append(f"ابدأ بـ «{first['title']}» — {'، '.join(first['why'][:2])}.")

    if stats["overflow_minutes"] > 0:
        bits = []
        if stats["tasks_unscheduled"]:
            bits.append(f"{stats['tasks_unscheduled']} مهمة بلا وقت أصلاً")
        if stats.get("tasks_started_not_finished"):
            bits.append(
                f"{stats['tasks_started_not_finished']} مهمة كبيرة تأخذ بداية فقط لا إنجازاً"
            )
        lines.append(
            f"نحو {stats['overflow_minutes']} دقيقة من العمل لن تُنجز اليوم — "
            + " و".join(bits)
            + ". هذا مذكور صراحةً ولم يُحذف بصمت."
        )

    st = d["study"]
    if st["due_count"]:
        subj = "، ".join(sorted({t["subject"] for t in st["due"][:4] if t["subject"]}))
        lines.append(
            f"المراجعة: {st['due_count']} موضوعاً مستحقاً"
            + (f" في {subj}" if subj else "")
            + f"، نحو {st['due_minutes']} دقيقة."
        )
    nearest = [s for s in st["subjects"] if s["days_to_exam"] is not None]
    if nearest:
        soon = min(nearest, key=lambda s: s["days_to_exam"])
        if soon["days_to_exam"] >= 0:
            lines.append(
                f"يفصلك عن {soon['name']} {soon['days_to_exam']} يوماً، وأنجزت "
                f"{soon['minutes_this_week']} من {soon['weekly_target_minutes']} دقيقة "
                f"مستهدفة هذا الأسبوع."
            )

    mo = d["money"]
    money_bits = []
    if mo["overdue"]:
        money_bits.append(f"{len(mo['overdue'])} دفعة متأخرة")
    if mo["due_soon"]:
        money_bits.append(f"{mo['due_soon_total_qar']:,.0f} ريال مستحقة خلال أسبوعين")
    if mo["budget_qar"]:
        money_bits.append(f"صُرف {mo['budget_used_pct']}% من موازنة الشهر")
    elif mo["month_to_date_qar"]:
        money_bits.append(f"صُرف {mo['month_to_date_qar']:,.0f} ريال هذا الشهر")
    if money_bits:
        lines.append("المال: " + "؛ ".join(money_bits) + ".")

    biz = d.get("business")
    if biz and not biz.get("error"):
        bits = []
        if biz.get("flag_count"):
            bits.append(f"{biz['flag_count']} ملاحظة من فحص صحة الأعمال")
        if biz.get("approvals_waiting"):
            bits.append(f"{len(biz['approvals_waiting'])} موافقة تنتظرك")
        comp = biz.get("competitive") or {}
        if comp.get("gap") is not None:
            bits.append(
                f"{comp['gap']} نقطة خلف {comp.get('leader_name')} في درجة التنافسية"
            )
        if bits:
            lines.append("إيليجانت بيبي: " + "؛ ".join(bits) + ".")

    lines.append(
        "كُتب هذا بالمحرك المحلي من بياناتك أنت — لم يُستدعَ أي نموذج لغوي، "
        "ولم يُولَّد أي شيء مما سبق."
    )
    return " ".join(lines)
