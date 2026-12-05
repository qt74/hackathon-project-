"""The output envelope must repair what it can and never raise."""
from __future__ import annotations

from app.agents.contract import validate_envelope


def test_requires_summary():
    env, problems = validate_envelope({})
    assert "missing 'summary'" in problems
    assert env["summary"] == ""


def test_non_object_input_does_not_raise():
    env, problems = validate_envelope("just prose")
    assert problems == ["output was not a JSON object"]
    assert env["summary"] == "just prose"
    env2, problems2 = validate_envelope(None)
    assert env2["summary"] == ""


def test_bare_strings_are_coerced_into_findings():
    env, _ = validate_envelope({"summary": "s", "findings": ["a claim"]})
    assert env["findings"][0]["statement"] == "a claim"
    assert env["findings"][0]["data_quality"] == "estimate"


def test_unknown_data_quality_is_downgraded_not_accepted():
    env, problems = validate_envelope(
        {"summary": "s", "findings": [{"statement": "x", "data_quality": "definitely_true"}]}
    )
    assert env["findings"][0]["data_quality"] == "estimate"
    assert any("not recognised" in p for p in problems)


def test_confidence_is_clamped():
    assert validate_envelope({"summary": "s", "confidence": 7})[0]["confidence"] == 1.0
    assert validate_envelope({"summary": "s", "confidence": -3})[0]["confidence"] == 0.0
    assert validate_envelope({"summary": "s", "confidence": "abc"})[0]["confidence"] == 0.5


def test_delegation_without_agent_is_dropped_with_a_problem():
    env, problems = validate_envelope({"summary": "s", "delegations": [{"title": "do it"}]})
    assert env["delegations"] == []
    assert any("without an agent" in p for p in problems)


def test_unparseable_metric_value_becomes_unavailable():
    env, _ = validate_envelope(
        {"summary": "s",
         "metrics_observed": [{"metric_key": "revenue", "value": "lots", "data_quality": "actual"}]}
    )
    m = env["metrics_observed"][0]
    assert m["value"] is None and m["data_quality"] == "unavailable"


def test_negative_costs_are_floored():
    env, _ = validate_envelope(
        {"summary": "s", "recommendations": [{"action": "a", "cost_qar": -40}]}
    )
    assert env["recommendations"][0]["cost_qar"] == 0.0


def test_priority_and_risk_fall_back_to_safe_defaults():
    env, _ = validate_envelope(
        {"summary": "s",
         "recommendations": [{"action": "a", "priority": "URGENT!!"}],
         "approval_requests": [{"kind": "spend", "title": "t", "risk": "fine"}]}
    )
    assert env["recommendations"][0]["priority"] == "p2"
    assert env["approval_requests"][0]["risk"] == "medium"
