"""The scorecard must ignore unevidenced and stale observations."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.models import Competitor, CompetitorObservation
from app.tools import competitive


def _competitor(db, business, name="Rival", is_self=False):
    c = Competitor(business_id=business.id, name=name, is_self=is_self)
    db.add(c)
    db.flush()
    return c


def _obs(db, business, comp, dimension, rating, *, evidence=True, age_days=1, confidence=0.9):
    o = CompetitorObservation(
        business_id=business.id, competitor_id=comp.id, dimension=dimension,
        observation="observed", rating=rating,
        evidence_url="https://example.com/page" if evidence else None,
        evidence_note=None, evidence_kind="public_website", confidence=confidence,
        observed_at=datetime.now(timezone.utc) - timedelta(days=age_days),
    )
    db.add(o)
    db.flush()
    return o


def test_weights_sum_to_one_hundred():
    assert sum(d.weight for d in competitive.DIMENSIONS) == 100
    assert len(competitive.DIMENSIONS) == 13


def test_unevidenced_observations_are_excluded_entirely(clean_db, business):
    c = _competitor(clean_db, business)
    _obs(clean_db, business, c, "pricing", 9.0, evidence=False)
    res = competitive.score_competitor(clean_db, business_id=business.id, competitor_id=c.id)
    assert res["observations_used"] == 0
    assert res["observations_excluded"]["no_evidence"] == 1
    assert res["total"] == 0.0
    assert res["coverage"] == 0.0
    assert res["scorecard"]["pricing"]["status"] == "no_evidence"


def test_stale_observations_are_excluded(clean_db, business):
    c = _competitor(clean_db, business)
    # pricing's freshness window is 30 days
    _obs(clean_db, business, c, "pricing", 9.0, age_days=400)
    res = competitive.score_competitor(clean_db, business_id=business.id, competitor_id=c.id)
    assert res["observations_excluded"]["stale"] == 1
    assert res["coverage"] == 0.0


def test_coverage_is_reported_beside_the_total(clean_db, business):
    c = _competitor(clean_db, business)
    _obs(clean_db, business, c, "pricing", 10.0)  # weight 12
    res = competitive.score_competitor(clean_db, business_id=business.id, competitor_id=c.id)
    assert res["total"] == 100.0           # perfect on what we measured
    assert res["coverage"] == 12.0         # but only 12% of the weight is measured
    assert res["reliability"] == "low"     # and the result says so


def test_confidence_weighted_mean(clean_db, business):
    c = _competitor(clean_db, business)
    _obs(clean_db, business, c, "pricing", 10.0, confidence=1.0)
    _obs(clean_db, business, c, "pricing", 0.0, confidence=1.0)
    res = competitive.score_competitor(clean_db, business_id=business.id, competitor_id=c.id)
    assert res["scorecard"]["pricing"]["rating"] == 5.0


def test_unknown_dimension_is_counted_not_scored(clean_db, business):
    c = _competitor(clean_db, business)
    o = _obs(clean_db, business, c, "pricing", 8.0)
    o.dimension = "vibes"
    clean_db.flush()
    res = competitive.score_competitor(clean_db, business_id=business.id, competitor_id=c.id)
    assert res["observations_excluded"]["unknown_dimension"] == 1


def test_weaknesses_need_evidence_on_both_sides(clean_db, business):
    us = _competitor(clean_db, business, name=business.name, is_self=True)
    rival = _competitor(clean_db, business, name="Rival")
    # Only we have evidence on pricing -> no weakness, it becomes a data gap.
    _obs(clean_db, business, us, "pricing", 5.0)
    scores = competitive.score_all(clean_db, business_id=business.id, persist=False)
    assert competitive.derive_weaknesses(scores) == []

    # Now the rival has evidence too, and is better -> a weakness appears.
    _obs(clean_db, business, rival, "pricing", 9.0)
    scores = competitive.score_all(clean_db, business_id=business.id, persist=False)
    ws = competitive.derive_weaknesses(scores)
    assert len(ws) == 1
    w = ws[0]
    for field in (
        "description", "evidence", "competitor_comparison", "business_impact",
        "recommended_solution", "owner_agent_slug", "priority", "expected_outcome",
        "verification_method", "verification_metric",
    ):
        assert w.get(field) not in (None, "", []), field
    # Cost is deliberately unknown until the owning agent sizes it.
    assert w["implementation_cost_qar"] is None
    assert w["owner_agent_slug"] == "pricing-analyst"


def test_small_gaps_are_not_weaknesses(clean_db, business):
    us = _competitor(clean_db, business, name=business.name, is_self=True)
    rival = _competitor(clean_db, business, name="Rival")
    _obs(clean_db, business, us, "pricing", 8.0)
    _obs(clean_db, business, rival, "pricing", 8.2)
    scores = competitive.score_all(clean_db, business_id=business.id, persist=False)
    assert competitive.derive_weaknesses(scores) == []


def test_every_dimension_maps_to_a_real_agent():
    from app.agents.catalog import AGENTS_BY_SLUG

    for d in competitive.DIMENSIONS:
        owner, metric, solution = competitive.DIMENSION_OWNERS[d.key]
        assert owner in AGENTS_BY_SLUG
        assert metric and solution
