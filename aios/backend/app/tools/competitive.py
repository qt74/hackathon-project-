"""Competitive scorecard and weakness engine.

Design rules that make this trustworthy rather than impressive:

* An observation with no evidence reference is ignored by the scorer. Not
  down-weighted — ignored. This is how "never fabricate competitor data" is
  enforced in code rather than in a prompt.
* Observations older than their dimension's freshness window are stale and are
  excluded, with the exclusion reported.
* The total is reported next to its **coverage**: scoring 82/100 on three of
  thirteen dimensions is not an 82, and the UI never shows the number alone.
* Weights and criteria are published with every scorecard, so the owner can
  disagree with the method rather than just the number.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Competitor, CompetitorObservation, CompetitorScore

METHOD_VERSION = "v1"


@dataclass(frozen=True)
class Dimension:
    key: str
    label: str
    label_ar: str
    weight: int           # out of 100
    freshness_days: int   # beyond this an observation is stale
    criteria: str         # what a 10 means, in one sentence


DIMENSIONS: list[Dimension] = [
    Dimension("product_range", "Product range", "تنوع المنتجات", 12, 120,
              "10 = covers every stage 0-6y with depth in the sizes parents actually buy."),
    Dimension("pricing", "Pricing", "التسعير", 12, 30,
              "10 = matched-basket price is competitive while holding premium margin."),
    Dimension("branding", "Branding", "العلامة التجارية", 8, 180,
              "10 = instantly recognisable, consistent across every touchpoint, bilingual."),
    Dimension("website_experience", "Website experience", "تجربة الموقع", 10, 90,
              "10 = fast, bilingual, filterable by age and size, checkout in under a minute."),
    Dimension("social_performance", "Social performance", "أداء التواصل الاجتماعي", 9, 30,
              "10 = consistent posting with engagement rate above category median."),
    Dimension("marketing_campaigns", "Marketing campaigns", "الحملات التسويقية", 7, 60,
              "10 = recognisable campaigns tied to real moments, repeated and refined."),
    Dimension("customer_reviews", "Customer reviews", "تقييمات العملاء", 9, 90,
              "10 = high rating on a meaningful review volume, complaints answered publicly."),
    Dimension("customer_experience", "Customer experience", "تجربة العميل", 8, 90,
              "10 = knowledgeable staff, easy returns, service in both languages."),
    Dimension("promotions", "Promotions", "العروض الترويجية", 5, 30,
              "10 = promotions that build loyalty without training customers to wait."),
    Dimension("market_positioning", "Market positioning", "التمركز في السوق", 6, 180,
              "10 = owns a clear position a parent could describe in one sentence."),
    Dimension("product_availability", "Product availability", "توفر المنتجات", 6, 30,
              "10 = the advertised item is in stock in the size requested."),
    Dimension("delivery", "Delivery service", "خدمة التوصيل", 5, 60,
              "10 = same-day across Doha, clear tracking, free above a sensible threshold."),
    Dimension("competitive_advantages", "Distinct advantages", "الميزات التنافسية", 3, 180,
              "10 = holds an advantage a competitor cannot copy within a year."),
]

DIMENSIONS_BY_KEY = {d.key: d for d in DIMENSIONS}
TOTAL_WEIGHT = sum(d.weight for d in DIMENSIONS)
assert TOTAL_WEIGHT == 100, f"dimension weights must sum to 100, got {TOTAL_WEIGHT}"

EVIDENCE_KINDS_ACCEPTED = {
    "public_website", "public_social", "public_review", "published_price",
    "press", "owner_input", "store_visit", "receipt",
}


def _has_evidence(o: CompetitorObservation) -> bool:
    return bool((o.evidence_url or "").strip() or (o.evidence_note or "").strip())


def score_competitor(
    db: Session, *, business_id: uuid.UUID, competitor_id: uuid.UUID, now: datetime | None = None
) -> dict:
    """Compute one scorecard. Pure function of the observations on record."""
    now = now or datetime.now(timezone.utc)
    obs = db.scalars(
        select(CompetitorObservation).where(
            CompetitorObservation.business_id == business_id,
            CompetitorObservation.competitor_id == competitor_id,
            CompetitorObservation.superseded.is_(False),
        )
    ).all()

    excluded = {"no_evidence": 0, "stale": 0, "no_rating": 0, "unknown_dimension": 0}
    per_dim: dict[str, list[CompetitorObservation]] = {d.key: [] for d in DIMENSIONS}

    for o in obs:
        d = DIMENSIONS_BY_KEY.get(o.dimension)
        if d is None:
            excluded["unknown_dimension"] += 1
            continue
        if not _has_evidence(o):
            excluded["no_evidence"] += 1
            continue
        observed = o.observed_at or o.created_at
        if observed.tzinfo is None:
            observed = observed.replace(tzinfo=timezone.utc)
        if observed < now - timedelta(days=d.freshness_days):
            excluded["stale"] += 1
            continue
        if o.rating is None:
            excluded["no_rating"] += 1
            continue
        per_dim[d.key].append(o)

    scorecard: dict[str, dict] = {}
    weighted_sum = 0.0
    covered_weight = 0
    for d in DIMENSIONS:
        items = per_dim[d.key]
        entry: dict = {
            "label": d.label,
            "label_ar": d.label_ar,
            "weight": d.weight,
            "criteria": d.criteria,
            "freshness_days": d.freshness_days,
            "observations": len(items),
            "evidence": [
                {
                    "observation": i.observation[:400],
                    "rating": float(i.rating),
                    "url": i.evidence_url,
                    "note": i.evidence_note,
                    "kind": i.evidence_kind,
                    "observed_at": (i.observed_at or i.created_at).isoformat(),
                    "confidence": float(i.confidence or 0.5),
                    "collected_by": i.collected_by,
                }
                for i in sorted(items, key=lambda x: x.observed_at or x.created_at, reverse=True)[:5]
            ],
        }
        if items:
            # Confidence-weighted mean of the 0-10 ratings.
            wsum = sum(float(i.rating) * float(i.confidence or 0.5) for i in items)
            csum = sum(float(i.confidence or 0.5) for i in items) or 1.0
            rating = round(wsum / csum, 2)
            entry["rating"] = rating
            entry["points"] = round(d.weight * rating / 10, 2)
            entry["status"] = "scored"
            weighted_sum += entry["points"]
            covered_weight += d.weight
        else:
            entry["rating"] = None
            entry["points"] = 0.0
            entry["status"] = "no_evidence"
        scorecard[d.key] = entry

    coverage = round(100 * covered_weight / TOTAL_WEIGHT, 1)
    # Reported on the covered weight only, so a thin scorecard is not inflated
    # by zeros — and `coverage` tells the reader how thin it is.
    total = round(100 * weighted_sum / covered_weight, 1) if covered_weight else 0.0
    return {
        "competitor_id": str(competitor_id),
        "method_version": METHOD_VERSION,
        "computed_at": now.isoformat(),
        "total": total,
        "total_basis": "weighted mean over dimensions with fresh evidence only",
        "coverage": coverage,
        "covered_weight": covered_weight,
        "observations_used": sum(len(v) for v in per_dim.values()),
        "observations_excluded": excluded,
        "scorecard": scorecard,
        "reliability": (
            "high" if coverage >= 75 else "medium" if coverage >= 45 else "low"
        ),
    }


def persist_score(db: Session, *, business_id: uuid.UUID, result: dict) -> CompetitorScore:
    row = CompetitorScore(
        business_id=business_id,
        competitor_id=uuid.UUID(result["competitor_id"]),
        total=result["total"],
        coverage=result["coverage"],
        scorecard=result["scorecard"],
        method_version=result["method_version"],
    )
    db.add(row)
    db.flush()
    return row


def score_all(db: Session, *, business_id: uuid.UUID, persist: bool = True) -> dict:
    comps = db.scalars(
        select(Competitor).where(Competitor.business_id == business_id, Competitor.active.is_(True))
    ).all()
    out = []
    for c in comps:
        res = score_competitor(db, business_id=business_id, competitor_id=c.id)
        res["name"] = c.name
        res["is_self"] = c.is_self
        res["website"] = c.website
        if persist:
            persist_score(db, business_id=business_id, result=res)
        out.append(res)
    us = next((r for r in out if r["is_self"]), None)
    rivals = [r for r in out if not r["is_self"]]
    return {
        "us": us,
        "competitors": sorted(rivals, key=lambda r: -r["total"]),
        "dimensions": [
            {"key": d.key, "label": d.label, "label_ar": d.label_ar, "weight": d.weight,
             "criteria": d.criteria, "freshness_days": d.freshness_days}
            for d in DIMENSIONS
        ],
        "method_version": METHOD_VERSION,
        "note": (
            "Totals are computed only from dimensions that have fresh, evidenced "
            "observations. Read `coverage` beside every total."
        ),
    }


# ---------------------------------------------------------------------------
# Gap -> weakness
# ---------------------------------------------------------------------------

#: Which agent owns a fix on each dimension, and the metric that verifies it.
DIMENSION_OWNERS: dict[str, tuple[str, str, str]] = {
    "product_range": ("inventory-manager", "in_stock_rate",
                      "Range review: add the missing stage/size depth and re-measure in-stock rate."),
    "pricing": ("pricing-analyst", "price_competitiveness",
                "Matched-basket price review with the margin effect modelled before any change."),
    "branding": ("brand-guardian", "brand_consistency",
                 "Brand audit against the guidelines, then fix the failing touchpoints."),
    "website_experience": ("conversion-optimizer", "conversion_rate",
                           "Find the largest measured drop-off and run one change against it."),
    "social_performance": ("social-media-manager", "engagement_rate",
                           "Rebuild the posting cadence around the formats that actually performed."),
    "marketing_campaigns": ("campaign-manager", "marketing_sourced_revenue",
                            "Run one campaign with a single primary KPI and a kill rule."),
    "customer_reviews": ("feedback-analyst", "csat",
                         "Cluster the complaints, fix the top theme, then ask for reviews."),
    "customer_experience": ("order-manager", "order_defect_rate",
                            "Fix the highest-cost service failure mode end to end."),
    "promotions": ("ads-strategist", "gross_margin",
                   "Replace blanket discounting with a targeted mechanic and watch margin."),
    "market_positioning": ("cso", "competitive_score",
                           "Choose and state one position, then align the touchpoints to it."),
    "product_availability": ("inventory-manager", "in_stock_rate",
                             "Reorder to cover, and set reorder points off real lead times."),
    "delivery": ("coo", "on_time_rate",
                 "Measure the current delivery promise against actuals, then close the gap."),
    "competitive_advantages": ("growth-strategist", "growth_rate",
                               "Identify one advantage we can build and test it cheaply."),
}


def derive_weaknesses(scores: dict, *, min_gap: float = 0.8, max_items: int = 10) -> list[dict]:
    """Turn evidenced score gaps into weakness candidates with all ten fields.

    Only dimensions where BOTH we and at least one competitor have evidence can
    produce a weakness — otherwise the 'gap' would be an artefact of missing
    data, and that is reported as a data gap instead.
    """
    us = scores.get("us")
    rivals = scores.get("competitors") or []
    candidates: list[dict] = []
    data_gaps: list[str] = []

    if not us:
        return []

    for d in DIMENSIONS:
        our = us["scorecard"].get(d.key, {})
        our_rating = our.get("rating")
        rival_points = [
            (r["name"], r["scorecard"][d.key]["rating"], r["scorecard"][d.key]["evidence"])
            for r in rivals
            if r["scorecard"].get(d.key, {}).get("rating") is not None
        ]
        if our_rating is None:
            data_gaps.append(f"No evidenced observation of our own {d.label.lower()}.")
            continue
        if not rival_points:
            data_gaps.append(f"No evidenced competitor observation for {d.label.lower()}.")
            continue
        best_name, best_rating, best_evidence = max(rival_points, key=lambda x: x[1])
        gap = round(best_rating - our_rating, 2)
        if gap < min_gap:
            continue
        owner, metric, solution = DIMENSION_OWNERS.get(
            d.key, ("ceo-brain", "objective_progress", "Assign an owner and define the fix.")
        )
        impact = round(min(100.0, gap * d.weight / 10 * 10), 1)  # gap x weight, 0-100ish
        candidates.append(
            {
                # 1. description
                "title": f"{d.label}: we trail {best_name} by {gap} points",
                "dimension": d.key,
                "description": (
                    f"Our evidenced {d.label.lower()} rating is {our_rating}/10 against "
                    f"{best_rating}/10 for {best_name}. Dimension weight is {d.weight}% of the "
                    f"competitive score. Criteria for a 10: {d.criteria}"
                ),
                # 2. evidence
                "evidence": (our.get("evidence") or [])[:3] + best_evidence[:3],
                # 3. competitor comparison
                "competitor_comparison": (
                    f"{best_name}: {best_rating}/10. Us: {our_rating}/10. "
                    f"All {len(rival_points)} evidenced competitors: "
                    + ", ".join(f"{n} {r}/10" for n, r, _ in sorted(rival_points, key=lambda x: -x[1]))
                ),
                # 4. business impact
                "business_impact": (
                    f"Closing this gap is worth up to {round(gap * d.weight / 10, 2)} points of "
                    f"competitive score. Business effect runs through `{metric}`; the size in QAR "
                    f"must be estimated by the owning agent from our own data, not assumed here."
                ),
                "impact_score": impact,
                "effort_score": round(d.weight / 2 + 3, 1),
                # 5. recommended solution
                "recommended_solution": solution,
                # 6. implementation cost  (unknown until the owner agent sizes it)
                "implementation_cost_qar": None,
                # 7. responsible agent
                "owner_agent_slug": owner,
                # 8. priority
                "priority": "p1" if impact >= 60 else "p2" if impact >= 25 else "p3",
                # 9. expected measurable outcome
                "expected_outcome": (
                    f"`{metric}` improves measurably within 90 days, and our {d.label.lower()} "
                    f"rating rises by at least {max(0.5, round(gap / 2, 1))} points on re-observation."
                ),
                # 10. verification method
                "verification_method": (
                    f"Re-observe {d.label.lower()} with fresh evidence after the change and "
                    f"compare `{metric}` against the baseline captured before it shipped."
                ),
                "verification_metric": metric,
            }
        )

    candidates.sort(key=lambda c: -c["impact_score"])
    for c in candidates:
        c["data_gaps"] = data_gaps
    return candidates[:max_items]
