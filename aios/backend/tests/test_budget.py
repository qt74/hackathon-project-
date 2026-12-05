"""Money controls. These are the tests that matter most to the owner."""
from __future__ import annotations

import pytest

from app import budget
from app.models import Workflow


def test_default_limits_are_created_once(clean_db, business):
    p = budget.position(clean_db, business.id)
    assert p["daily_limit"] == 50.0 and p["monthly_limit"] == 750.0
    assert p["daily_spent"] == 0.0 and p["currency"] == "QAR"
    # idempotent
    budget.position(clean_db, business.id)
    assert len(clean_db.query(budget.Budget).all()) == 2


def test_spend_advances_both_periods(clean_db, business):
    budget.record(clean_db, business_id=business.id, kind="llm", amount_qar=3.25,
                  provider="anthropic", model="m", tokens_in=100, tokens_out=50,
                  agent_slug="cmo")
    p = budget.position(clean_db, business.id)
    assert p["daily_spent"] == 3.25 and p["monthly_spent"] == 3.25
    assert p["daily_remaining"] == 46.75


def test_check_refuses_over_the_daily_limit(clean_db, business):
    budget.record(clean_db, business_id=business.id, kind="llm", amount_qar=49.0)
    ok, reason = budget.check(clean_db, business.id, 5.0)
    assert not ok and "daily limit" in reason


def test_require_raises_budget_exceeded(clean_db, business):
    budget.record(clean_db, business_id=business.id, kind="llm", amount_qar=50.0)
    with pytest.raises(budget.BudgetExceeded) as exc:
        budget.require(clean_db, business.id, 1.0)
    assert exc.value.scope == "daily"


def test_zero_cost_actions_are_always_allowed(clean_db, business):
    budget.record(clean_db, business_id=business.id, kind="llm", amount_qar=50.0)
    assert budget.check(clean_db, business.id, 0.0) == (True, None)


def test_soft_limit_allows_overspend(clean_db, business):
    budget.set_limit(clean_db, business.id, "daily", 10.0, hard_stop=False)
    budget.set_limit(clean_db, business.id, "monthly", 10.0, hard_stop=False)
    budget.record(clean_db, business_id=business.id, kind="llm", amount_qar=10.0)
    ok, _ = budget.check(clean_db, business.id, 5.0)
    assert ok, "a soft limit warns but does not block"


def test_reaching_the_limit_pauses_paid_workflows(clean_db, business):
    wf = clean_db.query(Workflow).filter_by(business_id=business.id,
                                            key="daily_health_check").first()
    wf.enabled = True
    clean_db.flush()
    budget.record(clean_db, business_id=business.id, kind="llm", amount_qar=50.0)
    paused = budget.enforce_pause(clean_db, business.id)
    assert "daily_health_check" in paused
    clean_db.refresh(wf)
    assert wf.enabled is False
    assert budget.position(clean_db, business.id)["daily_paused"] is True


def test_raising_the_limit_clears_the_pause(clean_db, business):
    budget.record(clean_db, business_id=business.id, kind="llm", amount_qar=50.0)
    budget.enforce_pause(clean_db, business.id)
    budget.set_limit(clean_db, business.id, "daily", 200.0)
    assert budget.position(clean_db, business.id)["daily_paused"] is False


def test_breakdown_reports_the_estimated_share(clean_db, business):
    budget.record(clean_db, business_id=business.id, kind="llm", amount_qar=4.0,
                  estimated=True, agent_slug="cfo", provider="openai")
    budget.record(clean_db, business_id=business.id, kind="image", amount_qar=1.0,
                  estimated=False, agent_slug="image-generator")
    b = budget.spend_breakdown(clean_db, business.id)
    assert b["total_qar"] == 5.0
    assert b["estimated_share"] == 0.8
    assert b["by_kind"] == {"llm": 4.0, "image": 1.0}
    assert b["by_agent"]["cfo"] == 4.0


def test_unverified_rates_are_flagged_as_estimates():
    from app.llm.pricing import cost_qar

    cost, estimated = cost_qar("anthropic", "whatever", 1_000_000, 0)
    assert cost > 0 and estimated is True
    cost2, estimated2 = cost_qar("offline", "deterministic", 1_000_000, 1_000_000)
    assert cost2 == 0.0 and estimated2 is False
