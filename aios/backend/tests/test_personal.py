"""The personal workspace.

The point of these tests is the same as the product's: the computed answers
must be real and the honest ones must stay honest. So they check arithmetic
(intervals, overflow, budgets) and they check refusals (no fabrication, no
sending, no cross-user reads).
"""
from __future__ import annotations

import asyncio
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.models import (
    PersonalExpense,
    PersonalGoal,
    PersonalTask,
    RecurringCommitment,
    StudySubject,
    StudyTopic,
)
from app.personal import brief as brief_engine
from app.personal import business as business_bridge
from app.personal import money as money_engine
from app.personal import planner, study
from app.personal import tasks as task_engine
from app.personal.install import install, starter_content
from app.personal.runner import PersonalAgentError, run_agent
from app.personal.team import (
    FORBIDDEN_FOR_PERSONAL_AGENTS,
    KNOWN_TOOLS,
    TEAM,
    TEAM_SLUGS,
    validate_team,
)
from app.personal.prompts import build_system, missing_prompt_files


def _task(db, user, title, **kw):
    row = PersonalTask(user_id=user.id, title=title, **kw)
    db.add(row)
    db.flush()
    return row


# ---------------------------------------------------------------------------
# the team itself
# ---------------------------------------------------------------------------
def test_the_team_is_internally_consistent():
    assert validate_team() == []
    assert len(TEAM) == 10
    assert len(set(TEAM_SLUGS)) == 10


def test_every_personal_agent_has_a_prompt_file():
    assert missing_prompt_files(TEAM_SLUGS) == []
    for a in TEAM:
        text = build_system(a)
        assert a.name in text
        # The constitution is present in every one of them, not just some.
        assert "Personal assistant — operating rules" in text
        assert "The computed facts are the facts" in text


def test_no_personal_agent_can_hold_a_forbidden_tool():
    for a in TEAM:
        assert not set(a.tools) & FORBIDDEN_FOR_PERSONAL_AGENTS, a.slug
        for t in a.tools:
            assert t in KNOWN_TOOLS


def test_install_is_idempotent(clean_db, owner_user):
    first = install(clean_db, owner_user)
    second = install(clean_db, owner_user)
    assert first["agents_created"] == 10
    assert second["agents_created"] == 0
    assert second["agents_updated"] == 10


def test_starter_content_is_labelled_and_runs_once(clean_db, personal):
    res = starter_content(clean_db, personal)
    assert res["tasks"] and res["subjects"]
    rows = clean_db.query(PersonalTask).filter_by(user_id=personal.id).all()
    assert all("Example" in t.title for t in rows)
    again = starter_content(clean_db, personal)
    assert "skipped" in again


# ---------------------------------------------------------------------------
# the planner
# ---------------------------------------------------------------------------
def test_the_plan_never_claims_more_than_the_day_holds(clean_db, personal):
    p = planner.get_profile(clean_db, personal.id)
    p.day_start, p.day_end = "09:00", "12:00"       # three hours, 180 minutes
    clean_db.flush()
    for i in range(6):
        _task(clean_db, personal, f"Task {i}", estimate_minutes=60, priority="p1")

    plan = planner.build_plan(clean_db, personal.id)
    s = plan["stats"]
    assert s["available_minutes"] == 180
    assert s["planned_minutes"] <= s["available_minutes"]
    # Six hours of work into three hours of day must show up as overflow, one
    # way or the other. Silence here would be the bug.
    assert s["overflow_minutes"] > 0
    assert s["tasks_unscheduled"] + s["tasks_started_not_finished"] > 0


def test_a_part_block_counts_its_unfinished_remainder(clean_db, personal):
    p = planner.get_profile(clean_db, personal.id)
    p.focus_block_minutes = 50
    clean_db.flush()
    _task(clean_db, personal, "A three hour job", estimate_minutes=180, priority="p0")

    plan = planner.build_plan(clean_db, personal.id)
    block = [b for b in plan["blocks"] if b["kind"] == "task"][0]
    assert block["partial"] is True
    assert block["minutes"] == 50
    assert block["remaining_minutes"] == 130
    assert plan["stats"]["unfinished_minutes"] == 130


def test_fixed_commitments_are_never_scheduled_over(clean_db, personal):
    tz = planner.tzinfo_for(planner.get_profile(clean_db, personal.id))
    today = datetime.now(tz).date()
    start = datetime.combine(today, datetime.min.time(), tzinfo=tz).replace(hour=11)
    _task(clean_db, personal, "Appointment", fixed_start=start, estimate_minutes=60)
    for i in range(4):
        _task(clean_db, personal, f"Work {i}", estimate_minutes=45, priority="p1")

    plan = planner.build_plan(clean_db, personal.id)
    fixed = [b for b in plan["blocks"] if b["kind"] == "commitment"][0]
    for b in plan["blocks"]:
        if b["kind"] == "commitment":
            continue
        assert b["end"] <= fixed["start"] or b["start"] >= fixed["end"], b


def test_a_rest_day_only_carries_urgent_work(clean_db, personal):
    p = planner.get_profile(clean_db, personal.id)
    tz = planner.tzinfo_for(p)
    today = datetime.now(tz).date()
    p.rest_days = [today.weekday()]
    clean_db.flush()
    _task(clean_db, personal, "Routine thing", priority="p3", estimate_minutes=30)
    _task(clean_db, personal, "Genuinely urgent", priority="p0", estimate_minutes=30)

    plan = planner.build_plan(clean_db, personal.id)
    assert plan["is_rest_day"] is True
    titles = [b["title"] for b in plan["blocks"] if b["kind"] == "task"]
    assert "Genuinely urgent" in titles
    assert "Routine thing" not in titles
    assert any(u["reason"] == "today is a rest day" for u in plan["unscheduled"])


def test_the_score_explains_itself(clean_db, personal):
    overdue = _task(
        clean_db, personal, "Overdue", priority="p2",
        due_at=datetime.now(timezone.utc) - timedelta(days=3),
    )
    later = _task(clean_db, personal, "Someday", priority="p3")
    today = datetime.now(timezone.utc).date()
    s1, why1 = planner.score_task(overdue, today=today, goal_ids=set())
    s2, _ = planner.score_task(later, today=today, goal_ids=set())
    assert s1 > s2
    assert any("overdue" in w for w in why1)


def test_the_day_review_measures_rather_than_asks(clean_db, personal):
    t = _task(clean_db, personal, "Did it", estimate_minutes=30)
    plan = planner.build_plan(clean_db, personal.id)
    planner.save_plan(clean_db, personal.id, plan)
    t.status, t.done_at = "done", datetime.now(timezone.utc)
    clean_db.flush()

    review = planner.review_day(clean_db, personal.id)
    assert review["had_plan"] is True
    assert review["completed_from_plan"] == 1
    assert review["completion_rate_pct"] == 100.0


# ---------------------------------------------------------------------------
# study
# ---------------------------------------------------------------------------
def test_sm2_intervals_grow_and_a_lapse_resets_them():
    reps, interval, ease = 0, 0, 2.5
    for _ in range(3):
        reps, interval, ease = study.next_interval(
            reps=reps, ease=ease, interval_days=interval, recall="good"
        )
    assert (reps, interval) == (3, 15)
    reps, interval, ease2 = study.next_interval(
        reps=reps, ease=ease, interval_days=interval, recall="again"
    )
    assert (reps, interval) == (0, 1)
    assert ease2 < ease               # failing a topic makes it come back sooner
    assert ease2 >= study.MIN_EASE


def test_a_topic_never_reviewed_is_due_today(clean_db, personal):
    subject = StudySubject(user_id=personal.id, name="Maths")
    clean_db.add(subject)
    clean_db.flush()
    clean_db.add(StudyTopic(user_id=personal.id, subject_id=subject.id, name="Integration"))
    clean_db.flush()

    due = study.due_topics(clean_db, personal.id)
    assert len(due) == 1
    assert due[0]["never_reviewed"] is True


def test_recording_a_review_moves_the_next_date_and_logs_minutes(clean_db, personal):
    subject = StudySubject(user_id=personal.id, name="Physics", weekly_target_minutes=120)
    clean_db.add(subject)
    clean_db.flush()
    topic = StudyTopic(user_id=personal.id, subject_id=subject.id, name="Optics")
    clean_db.add(topic)
    clean_db.flush()

    res = study.record_review(
        clean_db, user_id=personal.id, topic=topic, recall="good", minutes=30
    )
    assert res["after"]["interval_days"] == 1
    assert topic.next_review_on == datetime.now(timezone.utc).date() + timedelta(days=1)

    state = study.study_state(clean_db, personal.id)
    assert state["minutes_this_week"] == 30
    assert state["due_count"] == 0            # it is no longer due today
    assert state["study_streak_days"] == 1
    assert state["subjects"][0]["target_met_pct"] == 25.0


def test_study_state_says_unavailable_rather_than_zero(clean_db, personal):
    state = study.study_state(clean_db, personal.id)
    assert state["data_quality"] == "unavailable"
    assert "No subjects recorded" in state["note"]


# ---------------------------------------------------------------------------
# money
# ---------------------------------------------------------------------------
def test_month_end_dates_do_not_skip_a_cycle():
    assert money_engine.advance(date(2026, 1, 31), "monthly") == date(2026, 2, 28)
    assert money_engine.advance(date(2026, 3, 31), "monthly") == date(2026, 4, 30)
    assert money_engine.advance(date(2024, 2, 29), "yearly") == date(2025, 2, 28)


def test_no_budget_means_unavailable_not_zero(clean_db, personal):
    clean_db.add(
        PersonalExpense(
            user_id=personal.id, occurred_on=datetime.now(timezone.utc).date(),
            amount_qar=120, category="food",
        )
    )
    clean_db.flush()
    state = money_engine.money_state(clean_db, personal.id)
    assert state["month_to_date_qar"] == 120.0
    assert state["budget_qar"] is None
    assert state["budget_data_quality"] == "unavailable"
    assert state["budget_used_pct"] is None


def test_the_month_end_figure_is_labelled_an_estimate(clean_db, personal):
    clean_db.add(
        PersonalExpense(
            user_id=personal.id, occurred_on=datetime.now(timezone.utc).date(),
            amount_qar=100, category="food",
        )
    )
    clean_db.flush()
    state = money_engine.money_state(clean_db, personal.id)
    assert state["projection_data_quality"] == "estimate"
    assert "assumes" in state["projection_method"]


def test_only_automatic_payments_roll_themselves(clean_db, personal):
    yesterday = datetime.now(timezone.utc).date() - timedelta(days=2)
    manual = RecurringCommitment(
        user_id=personal.id, name="Rent", amount_qar=4000, cadence="monthly",
        next_due_on=yesterday, auto_pay=False,
    )
    auto = RecurringCommitment(
        user_id=personal.id, name="Streaming", amount_qar=40, cadence="monthly",
        next_due_on=yesterday, auto_pay=True,
    )
    clean_db.add_all([manual, auto])
    clean_db.flush()

    rolled = money_engine.roll_due_commitments(clean_db, personal.id)
    assert [r["name"] for r in rolled] == ["Streaming"]
    # The one you pay by hand stays overdue, because nothing here knows you paid.
    assert manual.next_due_on == yesterday
    state = money_engine.money_state(clean_db, personal.id)
    assert [o["name"] for o in state["overdue"]] == ["Rent"]


# ---------------------------------------------------------------------------
# tasks
# ---------------------------------------------------------------------------
def test_triage_flags_are_rules_not_opinions(clean_db, personal):
    old = _task(clean_db, personal, "Sitting here", status="todo")
    old.created_at = datetime.now(timezone.utc) - timedelta(days=30)
    _task(clean_db, personal, "Huge", estimate_minutes=240)
    _task(clean_db, personal, "Late", due_at=datetime.now(timezone.utc) - timedelta(days=1))
    _task(clean_db, personal, "Stuck", status="blocked", blocked_reason="waiting on supplier")
    clean_db.flush()

    t = task_engine.triage(clean_db, personal.id)
    assert [r["title"] for r in t["stale"]] == ["Sitting here"]
    assert [r["title"] for r in t["oversized"]] == ["Huge"]
    assert [r["title"] for r in t["overdue"]] == ["Late"]
    assert t["blocked"][0]["blocked_reason"] == "waiting on supplier"


def test_a_completed_routine_creates_its_next_occurrence(clean_db, personal):
    t = _task(
        clean_db, personal, "Daily walk", recurrence="daily", status="done",
        done_at=datetime.now(timezone.utc),
    )
    created = task_engine.roll_recurring(clean_db, personal.id)
    assert created and created[0]["title"] == "Daily walk"
    # Running it twice must not produce two copies.
    assert task_engine.roll_recurring(clean_db, personal.id) == []
    assert t.status == "done"


def test_a_lapsed_routine_is_named_with_its_date(clean_db, personal):
    t = _task(
        clean_db, personal, "Gym", recurrence="daily", status="done",
        done_at=datetime.now(timezone.utc) - timedelta(days=20),
    )
    t.created_at = datetime.now(timezone.utc) - timedelta(days=30)
    clean_db.flush()
    report = task_engine.routines_report(clean_db, personal.id)
    assert report["lapsed"]
    assert report["lapsed"][0]["title"] == "Gym"
    assert report["lapsed"][0]["days_since_last"] >= 19


def test_top_three_carries_its_reasons(clean_db, personal):
    goal = PersonalGoal(user_id=personal.id, title="Ship it", status="active")
    clean_db.add(goal)
    clean_db.flush()
    _task(clean_db, personal, "On the goal", goal_id=goal.id, priority="p1")
    _task(clean_db, personal, "Not on it", priority="p3")

    three = task_engine.top_three(clean_db, personal.id)
    assert three[0]["title"] == "On the goal"
    assert any("goal" in w for w in three[0]["why"])


# ---------------------------------------------------------------------------
# the business bridge
# ---------------------------------------------------------------------------
def test_the_business_bridge_only_raises_evidenced_flags(clean_db, personal, seeded):
    snap = business_bridge.business_snapshot(clean_db, seeded.id)
    assert snap["data_quality"] == "actual"
    created = business_bridge.flags_to_tasks(
        clean_db, user_id=personal.id, business_id=seeded.id, snapshot=snap
    )
    assert created
    assert all(c["evidence"] for c in created)
    rows = clean_db.query(PersonalTask).filter_by(user_id=personal.id, area="business").all()
    # They land in the inbox for you to decide on, not in today's plan.
    assert all(r.status == "inbox" for r in rows)
    assert all(r.origin_agent == "business-manager" for r in rows)


def test_the_same_business_flag_is_not_raised_twice(clean_db, personal, seeded):
    """Each call takes up to five flags, so a second call may pick up ones the
    first did not reach. What must never happen is the same flag twice."""
    first = business_bridge.flags_to_tasks(
        clean_db, user_id=personal.id, business_id=seeded.id
    )
    second = business_bridge.flags_to_tasks(
        clean_db, user_id=personal.id, business_id=seeded.id
    )
    assert first
    assert not ({c["title"] for c in first} & {c["title"] for c in second})

    third = business_bridge.flags_to_tasks(
        clean_db, user_id=personal.id, business_id=seeded.id
    )
    assert third == []            # every flag has now been raised once

    titles = [
        t.title for t in clean_db.query(PersonalTask).filter_by(
            user_id=personal.id, area="business"
        ).all()
    ]
    assert len(titles) == len(set(titles))


def test_a_flag_without_evidence_never_becomes_a_task(clean_db, personal, seeded):
    snapshot = {"flags": [{"severity": "high", "statement": "Something is wrong",
                           "evidence": "", "owner_agent": "cfo"}]}
    created = business_bridge.flags_to_tasks(
        clean_db, user_id=personal.id, business_id=seeded.id, snapshot=snapshot
    )
    assert created == []


# ---------------------------------------------------------------------------
# the brief
# ---------------------------------------------------------------------------
def test_the_brief_assembles_every_section(clean_db, personal, seeded):
    _task(clean_db, personal, "Something to do", priority="p1")
    data = brief_engine.assemble(
        clean_db, user_id=personal.id, business_id=seeded.id
    )
    for key in ("top_three", "needs_attention", "plan", "tasks", "study", "money", "business"):
        assert key in data, key
    text = brief_engine.narrate(data)
    assert "no language model was called" in text.lower()


def test_the_offline_brief_states_only_computed_numbers(clean_db, personal):
    _task(clean_db, personal, "One thing", estimate_minutes=30, priority="p1")
    data = brief_engine.assemble(clean_db, user_id=personal.id, business_id=None)
    text = brief_engine.narrate(data)
    assert str(data["plan"]["stats"]["planned_minutes"]) in text
    assert data["business"] is None


# ---------------------------------------------------------------------------
# running an agent
# ---------------------------------------------------------------------------
def test_every_agent_runs_offline_and_declares_it(clean_db, personal, seeded):
    subject = StudySubject(user_id=personal.id, name="Maths")
    clean_db.add(subject)
    clean_db.flush()
    clean_db.add(StudyTopic(user_id=personal.id, subject_id=subject.id, name="Algebra"))
    _task(clean_db, personal, "Work on something", priority="p1")
    clean_db.flush()

    for slug in TEAM_SLUGS:
        if slug == "tutor":
            continue                      # needs a topic_id; covered below
        res = asyncio.run(
            run_agent(clean_db, user=personal, slug=slug, business_id=seeded.id)
        )
        assert res["simulated"] is True, slug
        assert res["cost_qar"] == 0.0, slug
        assert res["envelope"]["summary"], slug
        assert res["envelope"]["confidence"] == 0.0, slug
        assert any("no ai provider" in g.lower() for g in res["envelope"]["data_gaps"]), slug


def test_the_tutor_refuses_without_a_topic(clean_db, personal):
    with pytest.raises(PersonalAgentError, match="topic_id"):
        asyncio.run(run_agent(clean_db, user=personal, slug="tutor"))


def test_a_paused_agent_does_not_run(clean_db, personal):
    from app.models import PersonalAgent
    from app.personal.runner import AgentPaused

    row = clean_db.query(PersonalAgent).filter_by(
        user_id=personal.id, slug="day-planner"
    ).first()
    row.enabled = False
    clean_db.flush()
    with pytest.raises(AgentPaused):
        asyncio.run(run_agent(clean_db, user=personal, slug="day-planner"))


def test_an_unknown_agent_is_refused(clean_db, personal):
    with pytest.raises(PersonalAgentError, match="unknown personal agent"):
        asyncio.run(run_agent(clean_db, user=personal, slug="does-not-exist"))


def test_the_emergency_stop_also_stops_personal_agents(clean_db, personal, monkeypatch):
    from app.config import get_settings

    s = get_settings()
    monkeypatch.setattr(s, "emergency_stop", True)
    with pytest.raises(PersonalAgentError, match="emergency stop"):
        asyncio.run(run_agent(clean_db, user=personal, slug="task-keeper"))


# ---------------------------------------------------------------------------
# the API
# ---------------------------------------------------------------------------
def test_the_personal_api_is_scoped_to_the_caller(client, auth, business):
    client.post("/api/me/setup", headers=auth)
    made = client.post(
        "/api/me/tasks", headers=auth,
        json={"title": "My own private task", "area": "life"},
    )
    assert made.status_code == 201, made.text

    other = client.post(
        "/api/auth/users", headers=auth,
        json={"email": "colleague@example.com", "password": "another-password-1",
              "role": "admin"},
    )
    assert other.status_code == 201, other.text
    token = client.post(
        "/api/auth/login",
        json={"email": "colleague@example.com", "password": "another-password-1"},
    ).json()["access_token"]
    theirs = client.get("/api/me/tasks", headers={"Authorization": f"Bearer {token}"})
    assert theirs.status_code == 200
    # An admin of the same business still cannot see another person's day.
    assert theirs.json()["tasks"] == []


def test_the_personal_api_needs_authentication(client):
    for path in ("/api/me/brief", "/api/me/tasks", "/api/me/team", "/api/me/money"):
        assert client.get(path).status_code == 401, path


def test_a_task_cannot_be_created_already_done(client, auth, business):
    r = client.post(
        "/api/me/tasks", headers=auth,
        json={"title": "Pretend it is finished", "status": "done"},
    )
    assert r.status_code == 400


def test_completing_a_task_stamps_the_time_and_rolls_the_routine(client, auth, business):
    made = client.post(
        "/api/me/tasks", headers=auth,
        json={"title": "Evening walk", "recurrence": "daily", "area": "health"},
    ).json()
    done = client.patch(
        f"/api/me/tasks/{made['id']}", headers=auth, json={"status": "done"}
    )
    assert done.status_code == 200
    body = done.json()
    assert body["done_at"] is not None
    assert body["recurrence_created"]


def test_the_brief_endpoint_says_how_its_prose_was_written(client, auth, business):
    r = client.get("/api/me/brief", headers=auth)
    assert r.status_code == 200
    body = r.json()
    assert body["narrative_simulated"] is True
    assert "offline engine" in body["narrative"]


def test_the_team_endpoint_lists_ten_with_what_each_does(client, auth, business):
    r = client.get("/api/me/team", headers=auth)
    assert r.status_code == 200
    team = r.json()["team"]
    assert len(team) == 10
    for a in team:
        assert a["does"] and a["role_title"] and a["name_ar"]


def test_marking_a_bill_paid_records_it_and_moves_the_date(client, auth, business):
    made = client.post(
        "/api/me/money/commitments", headers=auth,
        json={"name": "Internet", "amount_qar": 300, "cadence": "monthly",
              "next_due_on": date.today().isoformat()},
    ).json()
    paid = client.post(f"/api/me/money/commitments/{made['id']}/paid", headers=auth)
    assert paid.status_code == 200
    assert paid.json()["next_due_on"] > date.today().isoformat()
    expenses = client.get("/api/me/money/expenses", headers=auth).json()["expenses"]
    assert any(e["note"] == "Internet (marked paid)" for e in expenses)


def test_the_planner_leaves_the_inbox_alone(clean_db, personal):
    """An agent can put a task in the inbox; only the owner lets it take a slot."""
    from datetime import datetime, timezone

    from app.models import PersonalTask
    from app.personal import planner

    clean_db.add_all(
        [
            PersonalTask(
                user_id=personal.id, title="Suggested by an agent", area="business",
                status="inbox", estimate_minutes=60, source="agent",
                origin_agent="business-manager",
            ),
            PersonalTask(
                user_id=personal.id, title="Accepted by me", area="life",
                status="todo", estimate_minutes=60,
            ),
        ]
    )
    clean_db.flush()

    plan = planner.build_plan(clean_db, personal.id)
    titles = [b["title"] for b in plan["blocks"]]
    assert "Accepted by me" in titles
    assert "Suggested by an agent" not in titles
    unscheduled = [u["title"] for u in plan["unscheduled"]]
    assert "Suggested by an agent" not in unscheduled


def test_arabic_is_composed_from_the_same_numbers_not_translated(clean_db, personal):
    """The Arabic brief states the same computed facts as the English one."""
    from datetime import datetime, timedelta, timezone

    from app.models import PersonalTask
    from app.personal import brief as brief_engine

    clean_db.add(
        PersonalTask(
            user_id=personal.id, title="A task with a number on it", area="life",
            status="todo", estimate_minutes=45,
            due_at=datetime.now(timezone.utc) - timedelta(days=1),
        )
    )
    clean_db.flush()

    data = brief_engine.assemble(clean_db, user_id=personal.id, include_business=False)
    en = brief_engine.narrate(data, locale="en")
    ar = brief_engine.narrate(data, locale="ar")

    minutes = str(data["plan"]["stats"]["planned_minutes"])
    assert minutes in en and minutes in ar
    # Arabic is actually Arabic, and says the same thing about its own origin.
    assert any("؀" <= ch <= "ۿ" for ch in ar)
    assert "لم يُستدعَ أي نموذج لغوي" in ar
    assert "no language model was called" in en


def test_an_agent_answers_in_the_language_asked_for(clean_db, personal):
    """Wording follows the locale; the computed facts do not change."""
    import asyncio

    from app.personal.runner import run_agent

    en = asyncio.run(run_agent(clean_db, user=personal, slug="task-keeper", locale="en"))
    ar = asyncio.run(run_agent(clean_db, user=personal, slug="task-keeper", locale="ar"))

    assert en["computed"]["open_total"] == ar["computed"]["open_total"]
    assert any("؀" <= ch <= "ۿ" for ch in ar["envelope"]["summary"])
    assert not any("؀" <= ch <= "ۿ" for ch in en["envelope"]["summary"])


def test_the_business_bridge_says_in_arabic_that_its_flags_stay_english(clean_db, personal, business):
    """The bridge's own note translates; the company's flags deliberately do not.

    Those statements are the company engine's words, shown verbatim beside the
    evidence that produced them. Rewriting them here would put sentences the
    analysis never produced next to its numbers, so the Arabic note says
    plainly that they are the engine's own English.
    """
    from app.personal import business as bridge

    en = bridge.business_snapshot(clean_db, business.id, locale="en")
    ar = bridge.business_snapshot(clean_db, business.id, locale="ar")

    assert en["flag_count"] == ar["flag_count"]
    assert not any("؀" <= ch <= "ۿ" for ch in en["note"])
    assert any("؀" <= ch <= "ۿ" for ch in ar["note"])
    assert "بنصها الإنجليزي" in ar["note"]


def test_the_example_rows_are_written_in_the_language_you_chose(clean_db, personal):
    """Rows the system writes follow the language; rows you write never do.

    An Arabic workspace that starts with English example rows is a workspace
    half-translated, so `starter_content` composes its own words in both
    languages — the same rows, the same shape, the same labels.
    """
    from app.personal.install import starter_content

    ar = starter_content(clean_db, personal, locale="ar")
    assert ar["tasks"] == 4 and ar["topics"] == 2
    assert ar["locale"] == "ar"

    titles = [t.title for t in clean_db.scalars(
        select(PersonalTask).where(PersonalTask.user_id == personal.id)
    ).all()]
    assert titles, "the starter rows should exist"
    assert all(any("؀" <= ch <= "ۿ" for ch in t) for t in titles)
    # Still obviously examples, in either language.
    assert all(t.startswith("توضيحي") for t in titles)
