"""Deterministic business analysis.

This is where the OS's analytical value actually lives. These functions are
plain Python over the business's own data: they run identically with or without
an AI provider key, they are unit-testable, and they cannot hallucinate. The
language model's job is to narrate and prioritise their output — not to compute
it.

Every return value carries a ``data_quality`` summary so the caller can see how
much of the answer rests on real measurements.
"""
from __future__ import annotations

import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    Competitor,
    CompetitorScore,
    Experiment,
    Metric,
    Product,
    SpendLedger,
    Task,
    Weakness,
)


def _q(v, default=0.0) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


# ---------------------------------------------------------------------------
# Inventory
# ---------------------------------------------------------------------------
def inventory_health(
    db: Session,
    business_id: uuid.UUID,
    *,
    lead_time_days: int = 21,
    safety_days: int = 7,
    dead_stock_days: int = 90,
) -> dict:
    rows = db.scalars(
        select(Product).where(Product.business_id == business_id, Product.active.is_(True))
    ).all()
    reorder: list[dict] = []
    dead: list[dict] = []
    no_history: list[dict] = []
    total_stock_value = 0.0
    quality = Counter()

    for p in rows:
        quality[p.data_quality] += 1
        cost = _q(p.cost_qar)
        soh = int(p.stock_on_hand or 0)
        total_stock_value += cost * soh
        daily = _q(p.units_sold_30d) / 30.0
        if daily <= 0:
            if soh > 0:
                no_history.append(
                    {
                        "sku": p.sku,
                        "name": p.name,
                        "stock_on_hand": soh,
                        "cash_tied_qar": round(cost * soh, 2),
                        "reason": "no sales in the last 30 days",
                        "data_quality": p.data_quality,
                    }
                )
            continue
        cover_days = soh / daily
        item = {
            "sku": p.sku,
            "name": p.name,
            "category": p.category,
            "stock_on_hand": soh,
            "units_sold_30d": int(p.units_sold_30d or 0),
            "daily_velocity": round(daily, 3),
            "cover_days": round(cover_days, 1),
            "reorder_point": int(p.reorder_point or 0),
            "lead_time_days": lead_time_days,
            "cash_tied_qar": round(cost * soh, 2),
            "data_quality": p.data_quality,
        }
        # Reorder when cover will not survive the lead time plus a safety
        # buffer — waiting until cover equals lead time guarantees a stockout
        # if anything slips.
        if cover_days <= lead_time_days + safety_days or soh <= int(p.reorder_point or 0):
            # Cover the lead time plus 30 days of selling.
            target = daily * (lead_time_days + 30)
            qty = max(0, int(round(target - soh)))
            item["suggested_order_units"] = qty
            item["suggested_order_cost_qar"] = round(qty * cost, 2)
            item["stockout_in_days"] = round(cover_days, 1)
            item["severity"] = "critical" if cover_days <= lead_time_days / 2 else "high"
            reorder.append(item)
        elif cover_days >= dead_stock_days:
            item["severity"] = "cash_risk"
            dead.append(item)

    reorder.sort(key=lambda r: r["cover_days"])
    dead.sort(key=lambda r: -r["cash_tied_qar"])
    in_stock = sum(1 for p in rows if (p.stock_on_hand or 0) > 0)
    return {
        "skus": len(rows),
        "in_stock_rate_pct": round(100 * in_stock / len(rows), 1) if rows else None,
        "total_stock_value_qar": round(total_stock_value, 2),
        "reorder_now": reorder[:25],
        "reorder_total_cost_qar": round(sum(r["suggested_order_cost_qar"] for r in reorder), 2),
        "dead_stock": dead[:25],
        "dead_stock_value_qar": round(sum(d["cash_tied_qar"] for d in dead), 2),
        "no_sales_history": no_history[:25],
        "assumptions": {
            "lead_time_days": lead_time_days,
            "safety_days": safety_days,
            "reorder_trigger_days": lead_time_days + safety_days,
            "dead_stock_threshold_days": dead_stock_days,
            "velocity_window_days": 30,
            "note": "Velocity is units_sold_30d / 30. No seasonality applied — "
                    "say so when recommending depth for a seasonal line.",
        },
        "data_quality": dict(quality),
    }


# ---------------------------------------------------------------------------
# Margin
# ---------------------------------------------------------------------------
def margin_health(db: Session, business_id: uuid.UUID) -> dict:
    rows = db.scalars(
        select(Product).where(Product.business_id == business_id, Product.active.is_(True))
    ).all()
    per_sku: list[dict] = []
    revenue_30d = 0.0
    cogs_30d = 0.0
    missing_cost = []
    for p in rows:
        price, cost = _q(p.price_qar), _q(p.cost_qar)
        units = _q(p.units_sold_30d)
        if price <= 0 or cost <= 0:
            missing_cost.append(p.sku)
            continue
        unit_margin = price - cost
        revenue_30d += price * units
        cogs_30d += cost * units
        per_sku.append(
            {
                "sku": p.sku,
                "name": p.name,
                "category": p.category,
                "price_qar": round(price, 2),
                "cost_qar": round(cost, 2),
                "unit_margin_qar": round(unit_margin, 2),
                "margin_pct": round(100 * unit_margin / price, 1),
                "units_30d": int(units),
                "contribution_30d_qar": round(unit_margin * units, 2),
                "data_quality": p.data_quality,
            }
        )
    per_sku.sort(key=lambda r: -r["contribution_30d_qar"])
    losers = [r for r in per_sku if r["unit_margin_qar"] <= 0]
    thin = [r for r in per_sku if 0 < r["margin_pct"] < 20]
    gross = revenue_30d - cogs_30d
    top = per_sku[:10]
    contribution_total = sum(r["contribution_30d_qar"] for r in per_sku) or 1.0
    return {
        "revenue_30d_qar": round(revenue_30d, 2),
        "cogs_30d_qar": round(cogs_30d, 2),
        "gross_profit_30d_qar": round(gross, 2),
        "gross_margin_pct": round(100 * gross / revenue_30d, 1) if revenue_30d else None,
        "top_contributors": top,
        "top10_share_pct": round(100 * sum(r["contribution_30d_qar"] for r in top) / contribution_total, 1),
        "loss_making_skus": losers,
        "thin_margin_skus": thin[:15],
        "skus_missing_cost_or_price": missing_cost[:25],
        "method": "Unit margin x units sold in the last 30 days. Excludes operating "
                  "expense, returns and discounting unless those are in the ledger.",
    }


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------
def metric_series(
    db: Session, business_id: uuid.UUID, metric_key: str, *, days: int = 60
) -> dict:
    since = datetime.now(timezone.utc) - timedelta(days=days)
    rows = db.scalars(
        select(Metric)
        .where(
            Metric.business_id == business_id,
            Metric.metric_key == metric_key,
            Metric.period_start >= since,
        )
        .order_by(Metric.period_start)
    ).all()
    points = [
        {
            "period_start": r.period_start.isoformat(),
            "value": _q(r.value, None) if r.value is not None else None,
            "unit": r.unit,
            "data_quality": r.data_quality,
            "source": r.source,
        }
        for r in rows
    ]
    vals = [p["value"] for p in points if p["value"] is not None]
    half = len(vals) // 2
    prev = vals[:half]
    cur = vals[half:]
    avg_prev = sum(prev) / len(prev) if prev else None
    avg_cur = sum(cur) / len(cur) if cur else None
    change_pct = (
        round(100 * (avg_cur - avg_prev) / abs(avg_prev), 1)
        if avg_prev not in (None, 0) and avg_cur is not None
        else None
    )
    return {
        "metric_key": metric_key,
        "window_days": days,
        "points": points,
        "latest": points[-1] if points else None,
        "mean_first_half": round(avg_prev, 4) if avg_prev is not None else None,
        "mean_second_half": round(avg_cur, 4) if avg_cur is not None else None,
        "change_pct": change_pct,
        "direction": (
            "up" if change_pct and change_pct > 1 else
            "down" if change_pct and change_pct < -1 else
            "flat" if change_pct is not None else "unknown"
        ),
        "data_quality": dict(Counter(p["data_quality"] for p in points)),
        "available": bool(points),
    }


def metric_snapshot(db: Session, business_id: uuid.UUID, keys: list[str], *, days: int = 60) -> dict:
    out = {}
    for k in keys:
        s = metric_series(db, business_id, k, days=days)
        out[k] = {
            "value": s["latest"]["value"] if s["latest"] else None,
            "unit": s["latest"]["unit"] if s["latest"] else None,
            "data_quality": s["latest"]["data_quality"] if s["latest"] else "unavailable",
            "change_pct": s["change_pct"],
            "direction": s["direction"],
            "available": s["available"],
        }
    return out


# ---------------------------------------------------------------------------
# Metrics the system can compute about itself
# ---------------------------------------------------------------------------
def _upsert_metric(db, business_id, key, period_start, period_end, *, grain, value,
                   unit, source, note):
    row = db.scalars(
        select(Metric).where(
            Metric.business_id == business_id,
            Metric.metric_key == key,
            Metric.period_start == period_start,
            Metric.grain == grain,
        )
    ).first()
    if row is None:
        row = Metric(business_id=business_id, metric_key=key, period_start=period_start,
                     grain=grain)
        db.add(row)
    row.period_end = period_end
    row.value = value
    row.unit = unit
    row.data_quality = "actual"
    row.source = source
    row.note = note
    db.flush()
    return {"metric_key": key, "value": value, "unit": unit, "source": source}


def record_derived_metrics(db: Session, business_id: uuid.UUID) -> list[dict]:
    """Write the two metrics the system measures about itself.

    Neither is a business observation and neither is invented: AI operating cost
    is this month's own spend ledger summed, and the competitive score is the
    latest evidence-gated score for our own record. Both are ``actual`` because
    both are computed here, from rows in this database. Everything else on the
    metrics board comes from whatever the owner or an integration supplies.
    """
    from . import competitive  # local: competitive imports nothing from here

    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    written: list[dict] = []

    spend = db.scalar(
        select(func.coalesce(func.sum(SpendLedger.amount_qar), 0)).where(
            SpendLedger.business_id == business_id,
            SpendLedger.created_at >= month_start,
        )
    )
    written.append(
        _upsert_metric(
            db, business_id, "ai_operating_cost", month_start, now, grain="month",
            value=round(float(spend or 0), 4), unit="QAR", source="spend_ledger",
            note="Sum of this month's AI spend ledger, this system's own cost to run.",
        )
    )

    us = db.scalars(
        select(Competitor).where(Competitor.business_id == business_id, Competitor.is_self)
    ).first()
    if us is not None:
        score = competitive.score_competitor(db, business_id=business_id, competitor_id=us.id)
        if score["coverage"] > 0:
            written.append(
                _upsert_metric(
                    db, business_id, "competitive_score", month_start, now, grain="month",
                    value=float(score["total"]), unit="score", source="competitive_engine",
                    note=f"Weighted score over evidenced dimensions only; "
                         f"{score['coverage']}% of the weight is covered.",
                )
            )
    return written


# ---------------------------------------------------------------------------
# Composite health check — what the daily workflow runs
# ---------------------------------------------------------------------------
CORE_METRICS = [
    "revenue", "gross_margin", "operating_expense", "average_order_value",
    "conversion_rate", "csat", "repeat_rate", "website_sessions",
    "social_reach", "engagement_rate", "roas", "in_stock_rate",
    "ai_operating_cost", "competitive_score",
]


def business_health(db: Session, business_id: uuid.UUID) -> dict:
    inv = inventory_health(db, business_id)
    mar = margin_health(db, business_id)
    met = metric_snapshot(db, business_id, CORE_METRICS)

    flags: list[dict] = []
    if inv["reorder_now"]:
        worst = inv["reorder_now"][0]
        flags.append(
            {
                "severity": "high",
                "area": "inventory",
                "statement": f"{len(inv['reorder_now'])} SKU(s) at or below reorder cover; "
                             f"soonest stockout: {worst['sku']} in {worst['cover_days']} days.",
                "evidence": "computed from stock_on_hand and units_sold_30d",
                "owner_agent": "inventory-manager",
                "metric_key": "in_stock_rate",
            }
        )
    if inv["dead_stock_value_qar"] > 0:
        flags.append(
            {
                "severity": "medium",
                "area": "inventory",
                "statement": f"{inv['dead_stock_value_qar']:.0f} QAR of cash sits in stock with "
                             f"over {inv['assumptions']['dead_stock_threshold_days']} days of cover.",
                "evidence": "computed from stock_on_hand, cost and velocity",
                "owner_agent": "inventory-manager",
                "metric_key": "stock_turn",
            }
        )
    if mar["loss_making_skus"]:
        flags.append(
            {
                "severity": "high",
                "area": "finance",
                "statement": f"{len(mar['loss_making_skus'])} SKU(s) sell at or below landed cost.",
                "evidence": "price_qar vs cost_qar in the catalogue",
                "owner_agent": "pricing-analyst",
                "metric_key": "gross_margin",
            }
        )
    if mar["skus_missing_cost_or_price"]:
        flags.append(
            {
                "severity": "medium",
                "area": "data",
                "statement": f"{len(mar['skus_missing_cost_or_price'])} SKU(s) have no cost or no "
                             f"price, so margin cannot be computed for them.",
                "evidence": "catalogue completeness check",
                "owner_agent": "cfo",
                "metric_key": None,
            }
        )
    unavailable = [k for k, v in met.items() if not v["available"]]
    if unavailable:
        flags.append(
            {
                "severity": "medium",
                "area": "data",
                "statement": f"{len(unavailable)} core metric(s) have no data at all: "
                             + ", ".join(unavailable[:8]),
                "evidence": "metrics table",
                "owner_agent": "cto",
                "metric_key": None,
            }
        )
    declining = [k for k, v in met.items() if v["direction"] == "down" and v["available"]]
    for k in declining[:4]:
        flags.append(
            {
                "severity": "high",
                "area": "performance",
                "statement": f"`{k}` is down {abs(met[k]['change_pct'])}% on the prior period.",
                "evidence": "metrics table, 60-day window split in half",
                "owner_agent": "ceo-brain",
                "metric_key": k,
            }
        )

    order = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    flags.sort(key=lambda f: order.get(f["severity"], 9))
    return {
        "computed_at": datetime.now(timezone.utc).isoformat(),
        "inventory": inv,
        "margin": mar,
        "metrics": met,
        "flags": flags,
        "metrics_unavailable": unavailable,
        "metrics_declining": declining,
        "health_note": (
            "All figures are computed from this business's own records. Any metric "
            "marked seed_sample is demonstration data loaded at setup, not real trading data."
        ),
    }


# ---------------------------------------------------------------------------
# Learning loop
# ---------------------------------------------------------------------------
def prior_learnings(db: Session, business_id: uuid.UUID, *, limit: int = 20) -> list[dict]:
    rows = db.scalars(
        select(Experiment)
        .where(Experiment.business_id == business_id)
        .order_by(Experiment.created_at.desc())
        .limit(limit)
    ).all()
    return [
        {
            "hypothesis": r.hypothesis,
            "action": r.action_taken,
            "metric_key": r.metric_key,
            "verdict": r.verdict,
            "learning": r.learning,
            "ended_at": r.ended_at.isoformat() if r.ended_at else None,
        }
        for r in rows
    ]


def improvement_funnel(db: Session, business_id: uuid.UUID) -> dict:
    rows = db.scalars(select(Weakness).where(Weakness.business_id == business_id)).all()
    by_status = Counter(r.status for r in rows)
    exps = db.scalars(select(Experiment).where(Experiment.business_id == business_id)).all()
    by_verdict = Counter(e.verdict for e in exps)
    tasks = db.scalars(select(Task).where(Task.business_id == business_id)).all()
    return {
        "weaknesses_total": len(rows),
        "weaknesses_by_status": dict(by_status),
        "experiments_total": len(exps),
        "experiments_by_verdict": dict(by_verdict),
        "verified_improvements": by_verdict.get("success", 0),
        "failed_attempts": by_verdict.get("failure", 0),
        "inconclusive": by_verdict.get("inconclusive", 0),
        "tasks_total": len(tasks),
        "tasks_by_status": dict(Counter(t.status for t in tasks)),
        "cycle_note": "Observe → Analyse → Identify → Research → Recommend → Prioritise → "
                      "Approve → Execute → Measure → Learn",
    }
