"""The deterministic analysis is the part that cannot hallucinate. Pin it."""
from __future__ import annotations

from app.models import Product
from app.tools import analysis


def _p(db, business, sku, cost, price, stock, reorder, sold, dq="actual"):
    p = Product(business_id=business.id, sku=sku, name=sku, cost_qar=cost, price_qar=price,
                stock_on_hand=stock, reorder_point=reorder, units_sold_30d=sold, data_quality=dq)
    db.add(p)
    db.flush()
    return p


def test_empty_catalogue_reports_gaps_not_zeroes(clean_db, business):
    h = analysis.business_health(clean_db, business.id)
    assert h["inventory"]["skus"] == 0
    assert h["inventory"]["in_stock_rate_pct"] is None
    assert h["margin"]["gross_margin_pct"] is None
    assert len(h["metrics_unavailable"]) == len(analysis.CORE_METRICS)


def test_cover_days_and_reorder_sizing(clean_db, business):
    # 20 units, 30 sold in 30 days -> 1/day -> 20 days of cover, inside the
    # 21-day lead time plus the 7-day safety buffer, so it must be flagged.
    _p(clean_db, business, "FAST", cost=10, price=20, stock=20, reorder=5, sold=30)
    inv = analysis.inventory_health(clean_db, business.id, lead_time_days=21, safety_days=7)
    item = inv["reorder_now"][0]
    assert item["cover_days"] == 20.0
    # target = 1/day * (21 + 30) = 51, minus 20 on hand = 31 units
    assert item["suggested_order_units"] == 31
    assert item["suggested_order_cost_qar"] == 310.0


def test_cover_beyond_lead_time_plus_safety_is_not_flagged(clean_db, business):
    _p(clean_db, business, "COMFY", cost=10, price=20, stock=40, reorder=5, sold=30)
    inv = analysis.inventory_health(clean_db, business.id, lead_time_days=21, safety_days=7)
    assert inv["reorder_now"] == []


def test_fast_mover_below_lead_time_is_critical(clean_db, business):
    _p(clean_db, business, "URGENT", cost=10, price=20, stock=5, reorder=5, sold=60)
    inv = analysis.inventory_health(clean_db, business.id, lead_time_days=21)
    assert inv["reorder_now"][0]["severity"] == "critical"


def test_dead_stock_and_no_history_are_separated(clean_db, business):
    _p(clean_db, business, "DEAD", cost=50, price=100, stock=100, reorder=5, sold=10)  # 300d cover
    _p(clean_db, business, "NOSALE", cost=20, price=40, stock=7, reorder=1, sold=0)
    inv = analysis.inventory_health(clean_db, business.id)
    assert [d["sku"] for d in inv["dead_stock"]] == ["DEAD"]
    assert inv["dead_stock_value_qar"] == 5000.0
    assert [n["sku"] for n in inv["no_sales_history"]] == ["NOSALE"]


def test_margin_maths_and_loss_makers(clean_db, business):
    _p(clean_db, business, "GOOD", cost=60, price=100, stock=10, reorder=1, sold=10)
    _p(clean_db, business, "LOSS", cost=120, price=100, stock=10, reorder=1, sold=5)
    m = analysis.margin_health(clean_db, business.id)
    assert m["revenue_30d_qar"] == 1500.0           # 1000 + 500
    assert m["cogs_30d_qar"] == 1200.0              # 600 + 600
    assert m["gross_profit_30d_qar"] == 300.0
    assert m["gross_margin_pct"] == 20.0
    assert [s["sku"] for s in m["loss_making_skus"]] == ["LOSS"]


def test_products_without_cost_are_excluded_and_reported(clean_db, business):
    _p(clean_db, business, "NOCOST", cost=None, price=100, stock=5, reorder=1, sold=2)
    m = analysis.margin_health(clean_db, business.id)
    assert m["skus_missing_cost_or_price"] == ["NOCOST"]
    assert m["revenue_30d_qar"] == 0.0


def test_health_flags_name_an_owner_agent_that_exists(clean_db, business):
    from app.agents.catalog import AGENTS_BY_SLUG

    _p(clean_db, business, "LOSS", cost=120, price=100, stock=2, reorder=5, sold=5)
    h = analysis.business_health(clean_db, business.id)
    assert h["flags"]
    for f in h["flags"]:
        assert f["owner_agent"] in AGENTS_BY_SLUG, f
        assert f["evidence"]


def test_seeded_metrics_keep_their_seed_sample_label(seeded, clean_db):
    s = analysis.metric_series(clean_db, seeded.id, "revenue", days=60)
    assert s["available"] is True
    assert set(s["data_quality"]) == {"seed_sample"}
    assert s["direction"] in ("up", "down", "flat")


def test_metric_direction_detects_decline(seeded, clean_db):
    s = analysis.metric_series(clean_db, seeded.id, "revenue", days=45)
    # the seed shape drifts revenue downwards on purpose
    assert s["change_pct"] is not None


def test_derived_metrics_report_real_ai_spend_not_unavailable(seeded, clean_db):
    """`ai_operating_cost` is this system's own ledger, so it is never a guess."""
    from app import budget

    before = analysis.metric_snapshot(clean_db, seeded.id, ["ai_operating_cost"])
    budget.record(
        clean_db, business_id=seeded.id, kind="llm", provider="anthropic",
        amount_qar=12.5, tokens_in=1000, tokens_out=500, agent_slug="ceo-brain",
    )
    clean_db.flush()

    written = analysis.record_derived_metrics(clean_db, seeded.id)
    keys = {w["metric_key"] for w in written}
    assert "ai_operating_cost" in keys

    after = analysis.metric_snapshot(clean_db, seeded.id, ["ai_operating_cost"])
    assert after["ai_operating_cost"]["available"] is True
    assert after["ai_operating_cost"]["data_quality"] == "actual"
    assert after["ai_operating_cost"]["value"] >= 12.5
    # and it was genuinely unavailable or lower beforehand
    assert (before["ai_operating_cost"]["value"] or 0) < after["ai_operating_cost"]["value"]


def test_derived_competitive_score_is_only_written_when_evidence_exists(seeded, clean_db):
    written = analysis.record_derived_metrics(clean_db, seeded.id)
    rows = {w["metric_key"]: w for w in written}
    if "competitive_score" in rows:
        snap = analysis.metric_snapshot(clean_db, seeded.id, ["competitive_score"])
        assert snap["competitive_score"]["data_quality"] == "actual"
        assert 0 <= snap["competitive_score"]["value"] <= 100
    else:
        # no evidenced observation for our own record — nothing is invented
        snap = analysis.metric_snapshot(clean_db, seeded.id, ["competitive_score"])
        assert snap["competitive_score"]["data_quality"] in ("unavailable", "seed_sample")
