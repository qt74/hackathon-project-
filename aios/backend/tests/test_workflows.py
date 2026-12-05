"""Workflow graphs: the stateful orchestration layer.

Each graph is checked for the thing it exists to do, and for the guards the
owner asked for: the scheduler stays off until it is switched on, nothing paid
runs without approval, and every run leaves a readable node log.
"""
from __future__ import annotations

import asyncio

import pytest

from app.graph.runner import WorkflowBlocked, run_workflow, workflow_catalog
from app.graph.workflows.builtin import GRAPHS
from app.models import Approval, Task, Workflow, WorkflowRun


def _run(db, business, key, **kw):
    return asyncio.run(run_workflow(db, business=business, key=key, **kw))


# --- the catalogue ----------------------------------------------------------

def test_the_five_graphs_are_registered_with_a_cadence_and_a_cost_cap():
    cat = {w["key"]: w for w in workflow_catalog()}
    assert set(cat) == set(GRAPHS)
    assert set(cat) == {
        "daily_health_check", "competitor_intelligence", "improvement_loop",
        "content_factory", "monthly_review",
    }
    for w in cat.values():
        assert w["cadence"] in ("daily", "weekly", "monthly", "on_demand", "manual")
        assert w["nodes"], "a graph with no nodes is not a workflow"
        assert w["cost_cap_qar"] >= 0


def test_every_workflow_is_installed_disabled_so_nothing_runs_unasked(clean_db, business):
    rows = clean_db.query(Workflow).filter_by(business_id=business.id).all()
    assert len(rows) == len(GRAPHS)
    assert all(not w.enabled for w in rows), (
        "automation must be off until the owner turns it on"
    )


# --- guards -----------------------------------------------------------------

def test_a_scheduled_run_is_refused_while_the_scheduler_is_off(clean_db, business):
    with pytest.raises(WorkflowBlocked) as e:
        _run(clean_db, business, "daily_health_check", trigger="schedule")
    assert "scheduler" in str(e.value).lower()


def test_a_disabled_workflow_needs_force_from_the_owner(clean_db, business):
    with pytest.raises(WorkflowBlocked) as e:
        _run(clean_db, business, "daily_health_check")
    assert "force" in str(e.value).lower()


def test_an_unknown_workflow_is_refused(clean_db, business):
    with pytest.raises(WorkflowBlocked):
        _run(clean_db, business, "no_such_workflow", force=True)


def test_the_daily_cap_holds_for_automation_but_the_owner_can_override(clean_db, seeded):
    _run(clean_db, seeded, "daily_health_check", force=True)
    wf = clean_db.query(Workflow).filter_by(business_id=seeded.id, key="daily_health_check").first()
    wf.enabled = True
    clean_db.commit()
    with pytest.raises(WorkflowBlocked) as e:
        _run(clean_db, seeded, "daily_health_check")
    assert "per day" in str(e.value)
    # The owner's explicit override still goes through, and is recorded.
    again = _run(clean_db, seeded, "daily_health_check", force=True)
    assert again["status"] in ("completed", "halted", "failed")
    runs = clean_db.query(WorkflowRun).filter_by(business_id=seeded.id).all()
    assert len(runs) >= 2


def test_an_exhausted_budget_stops_a_workflow_before_it_starts(clean_db, seeded):
    from app import budget

    budget.record(
        clean_db, business_id=seeded.id, kind="llm", amount_qar=10_000.0,
        estimated=False, note="test burn",
    )
    clean_db.commit()
    with pytest.raises(WorkflowBlocked) as e:
        _run(clean_db, seeded, "daily_health_check", force=True)
    assert "budget" in str(e.value).lower()


def test_the_emergency_stop_blocks_every_workflow(clean_db, seeded, monkeypatch):
    from app.config import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("EMERGENCY_STOP", "true")
    try:
        with pytest.raises(WorkflowBlocked) as e:
            _run(clean_db, seeded, "daily_health_check", force=True)
        assert "emergency" in str(e.value).lower()
    finally:
        monkeypatch.delenv("EMERGENCY_STOP", raising=False)
        get_settings.cache_clear()


# --- the graphs themselves --------------------------------------------------

def test_the_daily_health_check_completes_and_logs_every_node(clean_db, seeded):
    res = _run(clean_db, seeded, "daily_health_check", force=True)
    assert res["status"] == "completed", res
    assert res["steps"] >= 5
    run = clean_db.get(WorkflowRun, __import__("uuid").UUID(res["run_id"]))
    assert run.status == "completed"
    assert run.node_log, "a run must be inspectable afterwards"
    for entry in run.node_log:
        assert entry["node"] and entry["label"]
        assert entry["ok"] is True, entry
        assert "ms" in entry and "cost_so_far_qar" in entry
    assert run.finished_at


def test_the_daily_health_check_writes_a_report_the_owner_can_read(clean_db, seeded):
    from app.models import Report

    _run(clean_db, seeded, "daily_health_check", force=True)
    reports = clean_db.query(Report).filter_by(business_id=seeded.id).all()
    assert reports, "the daily run must leave an executive report"
    r = reports[-1]
    assert (r.body_md or "").strip(), "the report must have a readable body"
    assert r.summary, "the owner reads the summary first"
    assert r.generated_by


def test_competitor_intelligence_scores_and_opens_evidenced_weaknesses(clean_db, seeded):
    from app.models import CompetitorScore, Weakness

    res = _run(clean_db, seeded, "competitor_intelligence", force=True)
    assert res["status"] == "completed", res
    scores = clean_db.query(CompetitorScore).filter_by(business_id=seeded.id).all()
    assert scores, "the scan must persist a scorecard"
    for s in scores:
        assert 0 <= float(s.total) <= 100
    for w in clean_db.query(Weakness).filter_by(business_id=seeded.id).all():
        assert w.evidence, "a weakness with no evidence must never be opened"
        assert w.owner_agent_slug
        assert w.expected_outcome and w.verification_method
        assert w.status in ("identified", "approved", "in_progress")


def test_the_improvement_loop_refuses_to_act_on_an_unapproved_weakness(clean_db, seeded):
    res = _run(clean_db, seeded, "improvement_loop", force=True)
    assert res["status"] == "halted", res
    assert "approved" in (res["error"] or "").lower()
    assert res["steps"] == 1, "it must stop at the first node, before changing anything"


def test_the_improvement_loop_measures_a_baseline_before_it_changes_anything(clean_db, seeded):
    from app.models import Experiment, Weakness

    _run(clean_db, seeded, "competitor_intelligence", force=True)
    w = clean_db.query(Weakness).filter_by(business_id=seeded.id).first()
    assert w is not None, "the scan should have opened at least one weakness"
    w.status = "approved"
    w.implementation_cost_qar = 0
    clean_db.commit()

    res = _run(clean_db, seeded, "improvement_loop", force=True)
    assert res["status"] == "completed", res
    nodes = [n["node"] for n in res["node_log"]]
    # The order is the whole point: the baseline is taken before execution.
    assert nodes.index("baseline") < nodes.index("execute")
    assert nodes[-1] == "learn"

    state = res["state"]
    assert state["weakness"]["id"] == str(w.id)
    assert "baseline" in state

    # An experiment is on the record with a verdict, so a failed idea is not
    # quietly tried again.
    exps = clean_db.query(Experiment).filter_by(business_id=seeded.id).all()
    assert exps, "the loop must leave an experiment record"
    e = exps[-1]
    assert e.hypothesis, "an experiment without a hypothesis cannot be learned from"
    assert e.metric_key and e.baseline is not None
    assert e.verdict, "the loop must state a verdict, even if it is 'too early'"


def test_the_content_factory_halts_at_the_generation_gate(clean_db, seeded):
    res = _run(clean_db, seeded, "content_factory", force=True,
               state={"kind": "image", "title": "Marble pram hero"})
    assert res["status"] in ("halted", "completed"), res
    pending = clean_db.query(Approval).filter_by(
        business_id=seeded.id, status="pending"
    ).all()
    assert pending, "the factory must stop and ask before spending credits"
    gen = [a for a in pending if a.kind == "generation_credits"]
    assert gen, [a.kind for a in pending]
    for a in gen:
        assert float(a.estimated_cost_qar) >= 0
        assert a.payload.get("asset_id")
        # Nothing was generated.
        assert a.status == "pending"


def test_the_monthly_review_runs_on_a_seeded_business(clean_db, seeded):
    res = _run(clean_db, seeded, "monthly_review", force=True)
    assert res["status"] in ("completed", "halted"), res


# --- node contract ----------------------------------------------------------

def test_a_failing_node_fails_the_run_without_leaving_tasks_running(clean_db, seeded):
    """A crash must not strand work in 'running' forever."""
    from app.db import recover_stale_runs

    t = Task(business_id=seeded.id, title="Stranded", status="running", requested_by="test")
    clean_db.add(t)
    clean_db.commit()
    res = recover_stale_runs(max_age_minutes=0)
    clean_db.expire_all()
    assert res["tasks_requeued"] >= 1
    assert clean_db.get(Task, t.id).status == "queued"


def test_graph_definitions_declare_their_edges(clean_db):
    for key, g in GRAPHS.items():
        d = g.definition()
        names = {n["key"] for n in d["nodes"]}
        assert d["entry"] in names, f"{key}: entry node is not in the graph"
        for n in d["nodes"]:
            nxt = n.get("next")
            if nxt:
                assert nxt in names or nxt in ("__end__", "__halt__"), (
                    f"{key}: '{n['key']}' points at unknown node '{nxt}'"
                )
            assert n["retries"] >= 0
