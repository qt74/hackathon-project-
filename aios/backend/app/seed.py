"""Bootstrap a business, and optionally load clearly-labelled demo data.

Everything loaded by ``seed_demo_data`` is written with
``data_quality="seed_sample"``. The API, the reports and the dashboard all
surface that label, so demonstration numbers can never be mistaken for the
business's real trading results. Competitor records are created with
placeholder names and a demonstration marker on every observation.
"""
from __future__ import annotations

import math
import random
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import budget
from .agents import loader as agent_loader
from .graph.runner import sync_workflows
from .integrations_catalog import CATALOG, status_for
from .memory.store import write_doc
from .models import (
    Business,
    Competitor,
    CompetitorObservation,
    Integration,
    Metric,
    Objective,
    Product,
    Setting,
    User,
)
from .security import hash_password

ELEGANT_BABY = {
    "slug": "elegant-baby",
    "name": "Elegant Baby",
    "name_ar": "إيليغانت بيبي",
    "industry": "Premium baby and children's retail",
    "market": "Qatar",
    "currency": "QAR",
    "locales": ["en", "ar"],
    "timezone": "Asia/Qatar",
    "brand": {
        "positioning": "Premium, calm, considered. For parents who buy carefully rather than often.",
        "tone": ["calm", "specific", "warm", "never urgent", "no exclamation marks"],
        "palette": {
            "sand": "#E8DCCB", "olive": "#4A5240", "ivory": "#FAF7F2",
            "clay": "#B07C5B", "ink": "#2B2A26",
        },
        "typography": {"latin": "a humanist serif for display, humanist sans for body",
                       "arabic": "a single family covering both display and body"},
        "rules": [
            "Arabic and English are equal; Arabic is written, not translated.",
            "No safety, medical or developmental claims about any product.",
            "Never show a product in a colourway we do not stock.",
            "Pure black and pure white are not in the palette.",
        ],
        "source": "owner-provided at setup; replace with your real brand book",
    },
    "profile": {
        "channels": ["retail store", "instagram", "whatsapp", "website"],
        "customer": "parents and gift-buyers of children aged 0-6 in Qatar",
        "peak_seasons": ["Ramadan and Eid", "back to school", "National Day", "newborn gifting year-round"],
    },
}

DEMO_PRODUCTS = [
    # (sku, en, ar, category, cost, price, stock, reorder, sold_30d)
    ("EB-1001", "Organic cotton sleepsuit 0-3m", "بيجامة قطن عضوي ٠-٣ أشهر", "Sleepwear", 71, 129, 14, 20, 42),
    ("EB-1002", "Organic cotton sleepsuit 3-6m", "بيجامة قطن عضوي ٣-٦ أشهر", "Sleepwear", 71, 129, 46, 20, 31),
    ("EB-1010", "Muslin swaddle set of 3", "أغطية موسلين طقم ٣", "Bedding", 88, 179, 7, 15, 28),
    ("EB-1020", "Bamboo hooded towel", "منشفة بامبو بغطاء رأس", "Bath", 64, 139, 52, 12, 11),
    ("EB-1031", "Wooden stacking toy", "لعبة تركيب خشبية", "Toys", 52, 119, 88, 10, 4),
    ("EB-1040", "Leather first shoes 12-18m", "حذاء جلد أول خطوات ١٢-١٨ شهر", "Footwear", 118, 229, 9, 10, 17),
    ("EB-1050", "Knitted blanket, ivory", "بطانية محبوكة عاجية", "Bedding", 96, 199, 23, 8, 14),
    ("EB-1060", "Silicone feeding set", "طقم تغذية سيليكون", "Feeding", 44, 95, 61, 20, 39),
    ("EB-1070", "Linen romper 6-12m", "رومبر كتان ٦-١٢ شهر", "Clothing", 83, 165, 4, 12, 22),
    ("EB-1080", "Nursery night light", "إضاءة ليلية للغرفة", "Nursery", 77, 149, 31, 10, 9),
    ("EB-1090", "Gift box: newborn essentials", "صندوق هدايا للمولود", "Gifting", 186, 395, 12, 6, 19),
    ("EB-1100", "Cotton cardigan 2-3y", "كارديغان قطن ٢-٣ سنوات", "Clothing", 92, 149, 74, 10, 3),
]

DEMO_METRIC_SHAPE = {
    # key: (base, daily_drift, noise, unit)
    "revenue": (9800, -12, 1600, "QAR"),
    "gross_margin": (41.5, -0.03, 1.8, "%"),
    "operating_expense": (4300, 4, 350, "QAR"),
    "average_order_value": (412, 0.4, 55, "QAR"),
    "conversion_rate": (1.9, -0.004, 0.35, "%"),
    "csat": (4.3, -0.002, 0.25, "score"),
    "repeat_rate": (24, 0.02, 3.0, "%"),
    "website_sessions": (1850, 3, 320, "count"),
    "social_reach": (14200, -40, 3100, "count"),
    "engagement_rate": (3.1, -0.01, 0.6, "%"),
    "in_stock_rate": (86, -0.08, 3.5, "%"),
}

DEMO_COMPETITORS = [
    ("Competitor A (rename me)", "direct"),
    ("Competitor B (rename me)", "direct"),
    ("Competitor C (rename me)", "adjacent"),
]

# (competitor index, dimension, observation, rating)
DEMO_OBSERVATIONS = [
    (0, "product_range", "Covers 0-8y with deep size runs in the core sleepwear line.", 8.5),
    (0, "pricing", "Matched sleepsuit listed below our shelf price.", 8.0),
    (0, "website_experience", "Bilingual site, filter by age and size, 3-step checkout.", 9.0),
    (0, "social_performance", "Posts most days; visible comment engagement.", 8.0),
    (0, "delivery", "Same-day within Doha advertised on the product page.", 9.0),
    (0, "customer_reviews", "High public rating on a large review count.", 8.5),
    (1, "product_range", "Narrow range, strongest in gifting sets.", 6.0),
    (1, "pricing", "Premium pricing above ours on matched items.", 5.5),
    (1, "branding", "Very consistent identity across store and social.", 9.0),
    (1, "website_experience", "English only; no age filter.", 5.0),
    (1, "promotions", "Rarely discounts; uses bundles instead.", 8.0),
    (2, "product_range", "Broad but shallow; sizes often unavailable.", 5.5),
    (2, "pricing", "Consistently cheapest on matched items.", 9.0),
    (2, "product_availability", "Frequently out of stock in the requested size.", 4.0),
    # our own position — the scorecard needs us scored too
    (-1, "product_range", "Strong 0-2y, thin from 3y upward.", 6.5),
    (-1, "pricing", "Premium shelf price; margin protected, basket competitive.", 6.0),
    (-1, "branding", "Clear premium identity, fully bilingual.", 8.5),
    (-1, "website_experience", "Bilingual but no size filter; checkout is 5 steps.", 5.5),
    (-1, "social_performance", "Posts 2-3 times a week; engagement below category median.", 5.0),
    (-1, "customer_reviews", "Good rating on a small review volume.", 6.5),
    (-1, "customer_experience", "Knowledgeable staff; returns handled case by case.", 7.0),
    (-1, "delivery", "Next-day in Doha; no tracking link.", 6.0),
    (-1, "promotions", "Seasonal discounting, twice a year.", 6.5),
    (-1, "product_availability", "Core sleepwear in stock; sizes 3y+ patchy.", 6.0),
    (-1, "market_positioning", "Premium, considered gifting — stated consistently.", 7.5),
    (-1, "marketing_campaigns", "Campaigns run at Ramadan and National Day only.", 5.0),
    (-1, "competitive_advantages", "Staff product knowledge and the gifting assortment.", 6.0),
]

DEMO_OBJECTIVES = [
    ("Lift gross margin from 41.5% to 45%", "gross_margin", 41.5, 45.0, "%", "quarter", "cfo", "p1"),
    ("Raise repeat purchase rate to 30%", "repeat_rate", 24.0, 30.0, "%", "quarter", "cro", "p1"),
    ("Reach a competitive score of 75", "competitive_score", None, 75.0, "score", "year", "cso", "p2"),
    ("Hold AI operating cost under 400 QAR a month", "ai_operating_cost", None, 400.0, "QAR", "month", "cfo", "p2"),
    ("Improve in-stock rate to 95%", "in_stock_rate", 86.0, 95.0, "%", "quarter", "coo", "p1"),
]


def sync_integrations(db: Session, business_id: uuid.UUID) -> dict:
    created = updated = 0
    for entry in CATALOG:
        status, missing = status_for(entry)
        row = db.scalars(
            select(Integration).where(
                Integration.business_id == business_id, Integration.provider == entry["provider"]
            )
        ).first()
        fields = dict(
            category=entry["category"], status=status, required_env=entry["required_env"],
            capabilities=entry["capabilities"], cost_model=entry["cost_model"],
            docs_url=entry["docs_url"] or None,
            config={"missing_env": missing, "blocked_without": entry["blocked_without"]},
            last_checked_at=datetime.now(timezone.utc),
        )
        if row is None:
            db.add(Integration(business_id=business_id, provider=entry["provider"], **fields))
            created += 1
        else:
            for k, v in fields.items():
                setattr(row, k, v)
            updated += 1
    db.flush()
    return {"integrations_created": created, "integrations_updated": updated}


DEFAULT_SETTINGS = {
    "approval_policy": {
        "always_require": [
            "spend", "subscription", "generation_credits", "publish", "ads", "price_change",
            "external_comms", "production_change", "data_delete", "share_sensitive",
        ],
        "auto_expire_hours": 168,
    },
    "locale": {"default": "en", "rtl_locales": ["ar"]},
    "notifications": {"on_approval_required": True, "on_workflow_failure": True,
                      "on_budget_pause": True},
    "display": {"theme": "system", "show_data_quality_badges": True},
}


async def bootstrap_business(
    db: Session, *, config: dict | None = None, owner_email: str | None = None,
    owner_password: str | None = None,
) -> dict:
    cfg = {**ELEGANT_BABY, **(config or {})}
    biz = db.scalars(select(Business).where(Business.slug == cfg["slug"])).first()
    if biz is None:
        biz = Business(
            slug=cfg["slug"], name=cfg["name"], name_ar=cfg.get("name_ar"),
            industry=cfg["industry"], market=cfg["market"], currency=cfg["currency"],
            locales=cfg["locales"], timezone=cfg["timezone"], brand=cfg.get("brand") or {},
            profile=cfg.get("profile") or {},
        )
        db.add(biz)
        db.flush()
    else:
        biz.name, biz.name_ar = cfg["name"], cfg.get("name_ar")
        biz.industry, biz.market, biz.currency = cfg["industry"], cfg["market"], cfg["currency"]
        biz.locales, biz.timezone = cfg["locales"], cfg["timezone"]
        biz.brand = cfg.get("brand") or biz.brand
        biz.profile = cfg.get("profile") or biz.profile
    db.flush()

    out = {"business_id": str(biz.id), "slug": biz.slug}
    out.update(agent_loader.sync(db, biz.id))
    out.update(sync_workflows(db, biz.id))
    out.update(sync_integrations(db, biz.id))

    for key, value in DEFAULT_SETTINGS.items():
        row = db.scalars(
            select(Setting).where(Setting.business_id == biz.id, Setting.key == key)
        ).first()
        if row is None:
            db.add(Setting(business_id=biz.id, key=key, value=value))
    budget.get_budget(db, biz.id, "daily")
    budget.get_budget(db, biz.id, "monthly")

    # Brand and policy memory — real configuration, not demo data.
    await write_doc(
        db, business_id=biz.id, kind="brand", title="Brand guidelines",
        body=_brand_doc(cfg), source="owner", data_quality="actual", confidence=1.0,
        replace_existing_title=True,
        tags=["brand", "guidelines"],
    )
    await write_doc(
        db, business_id=biz.id, kind="policy", title="Operating rules and approval policy",
        body=_policy_doc(), source="system", data_quality="actual", confidence=1.0,
        replace_existing_title=True, tags=["policy", "approvals"],
    )

    if owner_email and owner_password:
        existing = db.scalars(select(User).where(User.email == owner_email.lower())).first()
        if existing is None:
            db.add(
                User(
                    business_id=biz.id, email=owner_email.lower(),
                    password_hash=hash_password(owner_password), role="owner",
                    full_name="Owner",
                )
            )
            out["owner_created"] = owner_email.lower()
        else:
            out["owner_created"] = None
    db.commit()
    return out


async def seed_demo_data(db: Session, business: Business, *, days: int = 60, seed: int = 7) -> dict:
    """Load demonstration data. Everything is labelled ``seed_sample``."""
    rng = random.Random(seed)
    counts = {"products": 0, "metrics": 0, "competitors": 0, "observations": 0, "objectives": 0}

    for sku, en, ar, cat, cost, price, stock, reorder, sold in DEMO_PRODUCTS:
        row = db.scalars(
            select(Product).where(Product.business_id == business.id, Product.sku == sku)
        ).first()
        if row is None:
            row = Product(business_id=business.id, sku=sku)
            db.add(row)
            counts["products"] += 1
        row.name, row.name_ar, row.category = en, ar, cat
        row.cost_qar, row.price_qar = cost, price
        row.stock_on_hand, row.reorder_point, row.units_sold_30d = stock, reorder, sold
        row.data_quality = "seed_sample"
        row.brand = business.name
    db.flush()

    today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    for key, (base, drift, noise, unit) in DEMO_METRIC_SHAPE.items():
        for d in range(days, 0, -1):
            ps = today - timedelta(days=d)
            seasonal = 1 + 0.08 * math.sin(d / 7 * math.pi)
            value = (base + drift * (days - d)) * seasonal + rng.gauss(0, noise / 3)
            value = max(0.0, value)
            existing = db.scalars(
                select(Metric).where(
                    Metric.business_id == business.id, Metric.metric_key == key,
                    Metric.period_start == ps, Metric.grain == "day",
                )
            ).first()
            if existing:
                continue
            db.add(
                Metric(
                    business_id=business.id, metric_key=key, period_start=ps, period_end=ps,
                    grain="day", value=round(value, 4), unit=unit,
                    data_quality="seed_sample", source="seed",
                    note="Demonstration data generated at setup. Not real trading data.",
                )
            )
            counts["metrics"] += 1
    db.flush()

    us = db.scalars(
        select(Competitor).where(Competitor.business_id == business.id, Competitor.is_self.is_(True))
    ).first()
    if us is None:
        us = Competitor(
            business_id=business.id, name=business.name, market=business.market,
            is_self=True, tier="self", notes="Our own position, scored on the same criteria.",
        )
        db.add(us)
        counts["competitors"] += 1
    db.flush()

    comps: list[Competitor] = []
    for name, tier in DEMO_COMPETITORS:
        row = db.scalars(
            select(Competitor).where(Competitor.business_id == business.id, Competitor.name == name)
        ).first()
        if row is None:
            row = Competitor(
                business_id=business.id, name=name, market=business.market, tier=tier,
                notes="DEMONSTRATION RECORD — rename to a real competitor and replace every "
                      "observation with an evidenced one.",
            )
            db.add(row)
            counts["competitors"] += 1
        comps.append(row)
    db.flush()

    for idx, dimension, observation, rating in DEMO_OBSERVATIONS:
        target = us if idx == -1 else comps[idx]
        existing = db.scalars(
            select(CompetitorObservation).where(
                CompetitorObservation.business_id == business.id,
                CompetitorObservation.competitor_id == target.id,
                CompetitorObservation.dimension == dimension,
            )
        ).first()
        if existing:
            continue
        db.add(
            CompetitorObservation(
                business_id=business.id, competitor_id=target.id, dimension=dimension,
                observation=observation, rating=rating,
                evidence_url=None,
                evidence_note="DEMONSTRATION DATA loaded at setup — not a real observation. "
                              "Replace with a dated public source before relying on this score.",
                evidence_kind="owner_input", confidence=0.4, collected_by="seed",
                observed_at=datetime.now(timezone.utc) - timedelta(days=rng.randint(1, 20)),
            )
        )
        counts["observations"] += 1
    db.flush()

    for title, metric, base, target, unit, horizon, dept, prio in DEMO_OBJECTIVES:
        existing = db.scalars(
            select(Objective).where(Objective.business_id == business.id, Objective.title == title)
        ).first()
        if existing:
            continue
        db.add(
            Objective(
                business_id=business.id, title=title, metric_key=metric, baseline_value=base,
                target_value=target, unit=unit, horizon=horizon, owner_department=dept,
                priority=prio, status="active",
                description="Demonstration objective loaded at setup. Replace with your real "
                            "target and baseline.",
            )
        )
        counts["objectives"] += 1

    await write_doc(
        db, business_id=business.id, kind="product", title="Product catalogue summary",
        body="\n\n".join(
            f"{sku} — {en} / {ar}. Category {cat}. Landed cost {cost} QAR, shelf price {price} QAR "
            f"({round(100 * (price - cost) / price)}% margin). Stock {stock}, reorder at {reorder}, "
            f"{sold} units sold in 30 days."
            for sku, en, ar, cat, cost, price, stock, reorder, sold in DEMO_PRODUCTS
        ),
        source="seed", data_quality="seed_sample", confidence=0.4,
        replace_existing_title=True, tags=["catalogue", "demo"],
    )
    db.commit()
    return counts


def _brand_doc(cfg: dict) -> str:
    b = cfg.get("brand") or {}
    p = cfg.get("profile") or {}
    lines = [
        f"{cfg['name']} ({cfg.get('name_ar','')}) — {cfg['industry']} in {cfg['market']}. "
        f"Currency {cfg['currency']}. Languages: {', '.join(cfg['locales'])}.",
        "",
        f"Positioning: {b.get('positioning','not recorded')}",
        "",
        "Tone of voice: " + ", ".join(b.get("tone") or ["not recorded"]),
        "",
        "Palette: " + ", ".join(f"{k} {v}" for k, v in (b.get("palette") or {}).items()),
        "",
        "Typography: " + str(b.get("typography") or "not recorded"),
        "",
        "Hard rules:",
    ]
    lines += [f"- {r}" for r in (b.get("rules") or ["none recorded"])]
    lines += [
        "",
        "Channels: " + ", ".join(p.get("channels") or ["not recorded"]),
        f"Customer: {p.get('customer','not recorded')}",
        "Peak seasons: " + ", ".join(p.get("peak_seasons") or ["not recorded"]),
        "",
        f"Source: {b.get('source','owner')}",
    ]
    return "\n".join(lines)


def _policy_doc() -> str:
    return """\
Approval policy — the owner decides anything irreversible.

No agent may do any of the following without an approved approval record:
spend money, buy a subscription, consume paid generation credits, publish
content, launch or change an advertisement, change a product price, send a
message to a customer or supplier, change production systems, delete important
data, or share sensitive business information.

Budget policy. A daily and a monthly AI spending limit are enforced in code.
Every action that costs money is costed before it runs; if the estimate does not
fit the remaining limit the action is refused. When a limit is reached, paid
workflows are paused automatically and the pause is reported.

Data policy. Customer personal data is not written into prompts and is not sent
to any external tool. Customer records hold the minimum fields needed, and data
past its purpose is proposed for deletion rather than retained.

Evidence policy. Every factual claim carries a data-quality label: actual,
estimate, target, unavailable, or seed_sample (demonstration data loaded at
setup). Competitor observations without evidence are ignored by the scoring
engine. A stated data gap is an acceptable answer; an invented figure is not.
"""
