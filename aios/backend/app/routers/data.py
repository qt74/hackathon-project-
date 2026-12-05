"""Metrics, products, memory, finance, campaigns and content."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import budget
from ..agents.catalog import AGENTS_BY_SLUG
from ..deps import Biz, Db, Me
from ..llm.pricing import pricing_table
from ..memory.embeddings import embedding_backend
from ..memory.store import KINDS, search, stats, write_doc
from ..models import Agent, Campaign, ContentAsset, MemoryDoc, Metric, Product
from ..security import audit, require_role
from ..tools import analysis
from ..tools.content import KIND_PIPELINE, quote
from ..tools.registry import ToolContext, call_tool

router = APIRouter(tags=["data"])


# ------------------------------------------------------------- metrics
class MetricIn(BaseModel):
    metric_key: str = Field(min_length=1, max_length=64)
    value: float | None = None
    unit: str = "QAR"
    data_quality: str = Field(default="actual")
    period_start: datetime | None = None
    grain: str = "day"
    note: str | None = None


@router.get("/metrics")
def metrics_overview(db: Db, biz: Biz, days: int = Query(default=60, le=400)):
    snapshot = analysis.metric_snapshot(db, biz.id, analysis.CORE_METRICS, days=days)
    return {
        "snapshot": snapshot,
        "core_metrics": analysis.CORE_METRICS,
        "available": [k for k, v in snapshot.items() if v["available"]],
        "unavailable": [k for k, v in snapshot.items() if not v["available"]],
        "legend": {
            "actual": "measured from a connected source or entered by the owner",
            "estimate": "reasoned, with the method stated",
            "target": "a goal, not a measurement",
            "unavailable": "we do not have this",
            "seed_sample": "demonstration data loaded at setup — not real trading data",
        },
    }


@router.get("/metrics/{metric_key}")
def metric_detail(metric_key: str, db: Db, biz: Biz, days: int = Query(default=90, le=400)):
    return analysis.metric_series(db, biz.id, metric_key, days=days)


@router.post("/metrics", status_code=status.HTTP_201_CREATED)
def put_metric(body: MetricIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("analyst")(me)
    if body.data_quality not in {"actual", "estimate", "target", "unavailable", "seed_sample"}:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "unknown data_quality")
    ps = body.period_start or datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    if ps.tzinfo is None:
        ps = ps.replace(tzinfo=timezone.utc)
    row = db.scalars(
        select(Metric).where(
            Metric.business_id == biz.id, Metric.metric_key == body.metric_key,
            Metric.period_start == ps, Metric.grain == body.grain,
        )
    ).first() or Metric(
        business_id=biz.id, metric_key=body.metric_key, period_start=ps, period_end=ps,
        grain=body.grain,
    )
    row.value = body.value
    row.unit = body.unit
    row.data_quality = body.data_quality if body.value is not None else "unavailable"
    row.source = f"user:{me.email}"
    row.note = body.note
    db.add(row)
    audit(db, action="metric.written", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="metric", entity_id=body.metric_key, after=body.model_dump(mode="json"),
          request=request)
    db.commit()
    return {"metric_key": row.metric_key, "value": row.value, "data_quality": row.data_quality}


# ------------------------------------------------------------ products
class ProductIn(BaseModel):
    sku: str = Field(min_length=1, max_length=64)
    name: str
    name_ar: str | None = None
    category: str | None = None
    cost_qar: float | None = None
    price_qar: float | None = None
    stock_on_hand: int = 0
    reorder_point: int = 0
    units_sold_30d: int = 0
    data_quality: str = "actual"


@router.get("/products")
def list_products(db: Db, biz: Biz):
    rows = db.scalars(
        select(Product).where(Product.business_id == biz.id).order_by(Product.sku)
    ).all()
    return {
        "products": [
            {
                "id": str(p.id), "sku": p.sku, "name": p.name, "name_ar": p.name_ar,
                "category": p.category, "cost_qar": float(p.cost_qar or 0),
                "price_qar": float(p.price_qar or 0),
                "margin_pct": (
                    round(100 * (float(p.price_qar) - float(p.cost_qar)) / float(p.price_qar), 1)
                    if p.price_qar and p.cost_qar else None
                ),
                "stock_on_hand": p.stock_on_hand, "reorder_point": p.reorder_point,
                "units_sold_30d": p.units_sold_30d, "data_quality": p.data_quality,
                "active": p.active,
            }
            for p in rows
        ],
        "count": len(rows),
    }


@router.post("/products", status_code=status.HTTP_201_CREATED)
def upsert_product(body: ProductIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    p = db.scalars(
        select(Product).where(Product.business_id == biz.id, Product.sku == body.sku)
    ).first()
    before = None
    if p is None:
        p = Product(business_id=biz.id, sku=body.sku)
        db.add(p)
    else:
        before = {"price_qar": float(p.price_qar or 0), "cost_qar": float(p.cost_qar or 0)}
    for k, v in body.model_dump(exclude={"sku"}).items():
        setattr(p, k, v)
    audit(db, action="product.upserted", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="product", entity_id=body.sku, before=before,
          after=body.model_dump(mode="json"), request=request)
    db.commit()
    return {"sku": p.sku, "id": str(p.id)}


@router.get("/operations")
def operations(db: Db, biz: Biz):
    return {
        "inventory": analysis.inventory_health(db, biz.id),
        "margin": analysis.margin_health(db, biz.id),
    }


# -------------------------------------------------------------- memory
class MemoryIn(BaseModel):
    kind: str
    title: str = Field(min_length=2, max_length=300)
    body: str = Field(min_length=1)
    locale: str = "en"
    source: str = "owner"
    source_url: str | None = None
    confidence: float = Field(default=1.0, ge=0, le=1)
    data_quality: str = "actual"
    access_level: str = "internal"
    tags: list[str] = Field(default_factory=list)


@router.get("/memory")
def memory_index(db: Db, biz: Biz, kind: str | None = None, limit: int = Query(default=100, le=500)):
    stmt = select(MemoryDoc).where(MemoryDoc.business_id == biz.id)
    if kind:
        stmt = stmt.where(MemoryDoc.kind == kind)
    rows = db.scalars(stmt.order_by(MemoryDoc.updated_at.desc()).limit(limit)).all()
    return {
        "documents": [
            {
                "id": str(d.id), "kind": d.kind, "title": d.title, "locale": d.locale,
                "source": d.source, "source_url": d.source_url,
                "confidence": float(d.confidence or 0), "data_quality": d.data_quality,
                "access_level": d.access_level, "tags": d.tags,
                "chars": len(d.body or ""), "chunks": len(d.chunks),
                "updated_at": d.updated_at.isoformat() if d.updated_at else None,
            }
            for d in rows
        ],
        "stats": stats(db, biz.id),
        "kinds": KINDS,
        "embeddings": embedding_backend(),
    }


@router.get("/memory/search")
async def memory_search(
    db: Db, biz: Biz, q: str = Query(min_length=1), kinds: str | None = None,
    limit: int = Query(default=8, le=25),
):
    results = await search(
        db, business_id=biz.id, query=q,
        kinds=kinds.split(",") if kinds else None, limit=limit,
    )
    return {"query": q, "results": results, "backend": embedding_backend()}


@router.get("/memory/{doc_id}")
def memory_doc(doc_id: str, db: Db, biz: Biz):
    d = db.get(MemoryDoc, uuid.UUID(doc_id))
    if d is None or d.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "document not found")
    return {
        "id": str(d.id), "kind": d.kind, "title": d.title, "body": d.body, "locale": d.locale,
        "source": d.source, "source_url": d.source_url, "confidence": float(d.confidence or 0),
        "data_quality": d.data_quality, "access_level": d.access_level, "tags": d.tags,
        "meta": d.meta, "updated_at": d.updated_at.isoformat() if d.updated_at else None,
    }


@router.post("/memory", status_code=status.HTTP_201_CREATED)
async def memory_write(body: MemoryIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("analyst")(me)
    if body.kind not in KINDS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"kind must be one of {KINDS}")
    doc = await write_doc(
        db, business_id=biz.id, **body.model_dump(),
        meta={"written_by": me.email},
    )
    audit(db, action="memory.written", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="memory_doc", entity_id=str(doc.id),
          after={"kind": doc.kind, "title": doc.title}, request=request)
    db.commit()
    return {"id": str(doc.id), "title": doc.title, "chunks": len(doc.chunks)}


@router.delete("/memory/{doc_id}")
def memory_delete(doc_id: str, request: Request, db: Db, biz: Biz, me: Me):
    require_role("admin")(me)
    d = db.get(MemoryDoc, uuid.UUID(doc_id))
    if d is None or d.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "document not found")
    audit(db, action="memory.deleted", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="memory_doc", entity_id=str(d.id), before={"title": d.title, "kind": d.kind},
          request=request)
    db.delete(d)
    db.commit()
    return {"deleted": doc_id}


# ------------------------------------------------------------- finance
class BudgetIn(BaseModel):
    scope: str = Field(pattern="^(daily|monthly)$")
    limit_qar: float = Field(ge=0)
    hard_stop: bool = True


@router.get("/finance")
def finance(db: Db, biz: Biz, days: int = Query(default=30, le=180)):
    return {
        "currency": biz.currency,
        "budget": budget.position(db, biz.id),
        "spend": budget.spend_breakdown(db, biz.id, days=days),
        "margin": analysis.margin_health(db, biz.id),
        "pricing_rates": pricing_table(),
        "pricing_note": (
            "Rows marked verified=false use placeholder provider rates. Set real rates in "
            "backend/app/llm/pricing_overrides.json; until then every cost is an estimate."
        ),
    }


@router.put("/finance/budget")
def set_budget(body: BudgetIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("owner")(me)
    before = budget.position(db, biz.id)
    budget.set_limit(db, biz.id, body.scope, body.limit_qar, body.hard_stop)
    audit(db, action="budget.updated", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="budget", entity_id=body.scope, before=before,
          after=body.model_dump(), request=request)
    db.commit()
    return budget.position(db, biz.id)


@router.post("/finance/budget/resume")
def resume_budget(db: Db, biz: Biz, me: Me, request: Request):
    require_role("owner")(me)
    budget.reset_pause(db, biz.id)
    audit(db, action="budget.resumed", business_id=biz.id, actor_type="user", actor_id=me.email,
          request=request)
    db.commit()
    return budget.position(db, biz.id)


# ------------------------------------------------------- content/campaigns
class ContentIn(BaseModel):
    kind: str
    title: str = Field(min_length=2, max_length=300)
    locale: str = "en"
    product_sku: str | None = None
    campaign_id: str | None = None
    brief: dict = Field(default_factory=dict)
    body: str | None = None


class CampaignIn(BaseModel):
    name: str = Field(min_length=2, max_length=240)
    objective: str | None = None
    channel: str = "instagram"
    locale: str = "both"
    budget_qar: float = 0
    kpis: dict = Field(default_factory=dict)
    brief: dict = Field(default_factory=dict)


def _asset(a: ContentAsset) -> dict:
    pipeline = KIND_PIPELINE.get(a.kind, [])
    return {
        "id": str(a.id), "kind": a.kind, "title": a.title, "locale": a.locale,
        "stage": a.stage, "status": a.status, "brief": a.brief, "body": a.body,
        "prompt": a.prompt, "storyboard": a.storyboard, "media_url": a.media_url,
        "provider": a.provider, "product_sku": a.product_sku, "qa": a.qa,
        "brand_check": a.brand_check,
        "approval_id": str(a.approval_id) if a.approval_id else None,
        "cost_estimate_qar": float(a.cost_estimate_qar or 0),
        "cost_actual_qar": float(a.cost_actual_qar or 0),
        "campaign_id": str(a.campaign_id) if a.campaign_id else None,
        "published_at": a.published_at.isoformat() if a.published_at else None,
        "performance": a.performance,
        "pipeline": pipeline,
        "stage_index": pipeline.index(a.stage) if a.stage in pipeline else None,
        "created_at": a.created_at.isoformat(),
    }


@router.get("/content")
def list_content(db: Db, biz: Biz, stage: str | None = None, kind: str | None = None):
    stmt = select(ContentAsset).where(ContentAsset.business_id == biz.id)
    if stage:
        stmt = stmt.where(ContentAsset.stage == stage)
    if kind:
        stmt = stmt.where(ContentAsset.kind == kind)
    rows = db.scalars(stmt.order_by(ContentAsset.updated_at.desc()).limit(200)).all()
    return {
        "assets": [_asset(a) for a in rows],
        "pipelines": KIND_PIPELINE,
        "stages": ["research", "strategy", "script", "storyboard", "generation", "qa",
                   "brand_review", "owner_approval", "publishing", "analysis", "done"],
        "paid_stages": ["generation", "publishing"],
        "quotes": {k: quote(k) for k in KIND_PIPELINE},
    }


@router.post("/content", status_code=status.HTTP_201_CREATED)
async def create_content(body: ContentIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    ctx = ToolContext(
        db=db, business=biz, actor=f"user:{me.email}",
        agent_def=AGENTS_BY_SLUG["content-manager"],
        agent_row=db.scalars(
            select(Agent).where(Agent.business_id == biz.id, Agent.slug == "content-manager")
        ).first(),
    )
    try:
        res = await call_tool(ctx, "content.draft", body.model_dump(exclude_none=True))
    except Exception as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))
    audit(db, action="content.created", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="content_asset", entity_id=res["asset_id"], after=res, request=request)
    db.commit()
    return res


@router.post("/content/{asset_id}/advance")
async def advance_content(asset_id: str, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    a = db.get(ContentAsset, uuid.UUID(asset_id))
    if a is None or a.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "asset not found")
    ctx = ToolContext(
        db=db, business=biz, actor=f"user:{me.email}",
        agent_def=AGENTS_BY_SLUG["content-manager"],
        agent_row=db.scalars(
            select(Agent).where(Agent.business_id == biz.id, Agent.slug == "content-manager")
        ).first(),
    )
    res = await call_tool(ctx, "content.draft", {"asset_id": asset_id, "advance": True})
    db.commit()
    return res


@router.get("/campaigns")
def list_campaigns(db: Db, biz: Biz):
    rows = db.scalars(
        select(Campaign).where(Campaign.business_id == biz.id).order_by(Campaign.created_at.desc())
    ).all()
    return {
        "campaigns": [
            {
                "id": str(c.id), "name": c.name, "objective": c.objective, "channel": c.channel,
                "locale": c.locale, "status": c.status,
                "budget_qar": float(c.budget_qar or 0), "spent_qar": float(c.spent_qar or 0),
                "kpis": c.kpis, "performance": c.performance, "brief": c.brief,
                "created_at": c.created_at.isoformat(),
            }
            for c in rows
        ]
    }


@router.post("/campaigns", status_code=status.HTTP_201_CREATED)
def create_campaign(body: CampaignIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("operator")(me)
    c = Campaign(business_id=biz.id, status="draft", **body.model_dump())
    db.add(c)
    audit(db, action="campaign.created", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="campaign", entity_id=str(c.id), after=body.model_dump(), request=request)
    db.commit()
    return {"id": str(c.id), "name": c.name, "status": c.status,
            "note": "Created as a draft. Launching paid promotion needs an 'ads' approval."}
