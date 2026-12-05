"""Competitor intelligence, weaknesses and the improvement loop."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select

from .. import events
from ..agents.catalog import AGENTS_BY_SLUG
from ..deps import Biz, Db, Me
from ..models import Competitor, CompetitorObservation, Experiment, Weakness
from ..orchestrator import brain
from ..security import audit, require_role
from ..tools import competitive
from ..tools.analysis import improvement_funnel, metric_series

router = APIRouter(tags=["intelligence"])


class CompetitorIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    website: str | None = None
    tier: str = Field(default="direct")
    notes: str | None = None


class ObservationIn(BaseModel):
    dimension: str
    observation: str = Field(min_length=3, max_length=4000)
    rating: float | None = Field(default=None, ge=0, le=10)
    evidence_url: str | None = None
    evidence_note: str | None = None
    evidence_kind: str = "owner_input"
    confidence: float = Field(default=0.7, ge=0, le=1)
    observed_at: datetime | None = None

    @model_validator(mode="after")
    def _needs_evidence(self):
        if not (self.evidence_url or self.evidence_note):
            raise ValueError(
                "an observation needs evidence_url or evidence_note — the scorer ignores "
                "unevidenced observations, so recording one without evidence is misleading"
            )
        if self.dimension not in competitive.DIMENSIONS_BY_KEY:
            raise ValueError(
                f"unknown dimension '{self.dimension}'. Valid: "
                f"{sorted(competitive.DIMENSIONS_BY_KEY)}"
            )
        return self


class WeaknessDecision(BaseModel):
    note: str | None = None
    implementation_cost_qar: float | None = None
    owner_agent_slug: str | None = None


@router.get("/competitors")
def list_competitors(db: Db, biz: Biz):
    rows = db.scalars(
        select(Competitor).where(Competitor.business_id == biz.id).order_by(
            Competitor.is_self.desc(), Competitor.name
        )
    ).all()
    out = []
    for c in rows:
        obs = db.scalars(
            select(CompetitorObservation).where(
                CompetitorObservation.competitor_id == c.id,
                CompetitorObservation.superseded.is_(False),
            )
        ).all()
        out.append(
            {
                "id": str(c.id), "name": c.name, "website": c.website, "tier": c.tier,
                "is_self": c.is_self, "active": c.active, "notes": c.notes,
                "observations": len(obs),
                "dimensions_covered": sorted({o.dimension for o in obs}),
                "evidenced": sum(1 for o in obs if (o.evidence_url or o.evidence_note)),
                "demonstration_data": any(
                    "DEMONSTRATION" in (o.evidence_note or "") for o in obs
                ),
            }
        )
    return {"competitors": out, "dimensions": [
        {"key": d.key, "label": d.label, "label_ar": d.label_ar, "weight": d.weight,
         "criteria": d.criteria, "freshness_days": d.freshness_days}
        for d in competitive.DIMENSIONS
    ]}


@router.post("/competitors", status_code=status.HTTP_201_CREATED)
def add_competitor(body: CompetitorIn, request: Request, db: Db, biz: Biz, me: Me):
    require_role("analyst")(me)
    if db.scalars(
        select(Competitor).where(Competitor.business_id == biz.id, Competitor.name == body.name)
    ).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "that competitor already exists")
    c = Competitor(business_id=biz.id, market=biz.market, **body.model_dump())
    db.add(c)
    audit(db, action="competitor.created", business_id=biz.id, actor_type="user",
          actor_id=me.email, entity="competitor", entity_id=str(c.id),
          after=body.model_dump(), request=request)
    db.commit()
    return {"id": str(c.id), "name": c.name}


@router.patch("/competitors/{competitor_id}")
def rename_competitor(competitor_id: str, body: CompetitorIn, db: Db, biz: Biz, me: Me,
                      request: Request):
    require_role("analyst")(me)
    c = db.get(Competitor, uuid.UUID(competitor_id))
    if c is None or c.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "competitor not found")
    before = {"name": c.name, "website": c.website}
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(c, k, v)
    audit(db, action="competitor.updated", business_id=biz.id, actor_type="user",
          actor_id=me.email, entity="competitor", entity_id=str(c.id), before=before,
          after=body.model_dump(exclude_none=True), request=request)
    db.commit()
    return {"id": str(c.id), "name": c.name}


@router.get("/competitors/{competitor_id}/observations")
def list_observations(competitor_id: str, db: Db, biz: Biz):
    rows = db.scalars(
        select(CompetitorObservation).where(
            CompetitorObservation.business_id == biz.id,
            CompetitorObservation.competitor_id == uuid.UUID(competitor_id),
        ).order_by(CompetitorObservation.observed_at.desc())
    ).all()
    return {
        "observations": [
            {
                "id": str(o.id), "dimension": o.dimension, "observation": o.observation,
                "rating": float(o.rating) if o.rating is not None else None,
                "evidence_url": o.evidence_url, "evidence_note": o.evidence_note,
                "evidence_kind": o.evidence_kind, "confidence": float(o.confidence or 0),
                "collected_by": o.collected_by, "superseded": o.superseded,
                "observed_at": (o.observed_at or o.created_at).isoformat(),
                "stale": _is_stale(o),
            }
            for o in rows
        ]
    }


def _is_stale(o: CompetitorObservation) -> bool:
    d = competitive.DIMENSIONS_BY_KEY.get(o.dimension)
    if d is None:
        return True
    observed = o.observed_at or o.created_at
    if observed.tzinfo is None:
        observed = observed.replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - observed).days > d.freshness_days


@router.post("/competitors/{competitor_id}/observations", status_code=status.HTTP_201_CREATED)
def add_observation(competitor_id: str, body: ObservationIn, request: Request, db: Db, biz: Biz,
                    me: Me):
    require_role("analyst")(me)
    c = db.get(Competitor, uuid.UUID(competitor_id))
    if c is None or c.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "competitor not found")
    o = CompetitorObservation(
        business_id=biz.id, competitor_id=c.id, collected_by=f"user:{me.email}",
        observed_at=body.observed_at or datetime.now(timezone.utc),
        **body.model_dump(exclude={"observed_at"}),
    )
    db.add(o)
    audit(db, action="competitor.observed", business_id=biz.id, actor_type="user",
          actor_id=me.email, entity="competitor_observation", entity_id=str(o.id),
          after={"competitor": c.name, "dimension": o.dimension}, request=request)
    db.commit()
    return {"id": str(o.id), "competitor": c.name, "dimension": o.dimension}


@router.get("/competitors/scorecard")
def scorecard(db: Db, biz: Biz, persist: bool = False):
    return competitive.score_all(db, business_id=biz.id, persist=persist)


@router.post("/competitors/score")
def recompute(db: Db, biz: Biz, me: Me):
    require_role("analyst")(me)
    res = competitive.score_all(db, business_id=biz.id, persist=True)
    db.commit()
    return res


@router.get("/weaknesses")
def list_weaknesses(db: Db, biz: Biz, status_filter: str | None = Query(default=None, alias="status")):
    stmt = select(Weakness).where(Weakness.business_id == biz.id)
    if status_filter:
        stmt = stmt.where(Weakness.status.in_(status_filter.split(",")))
    rows = db.scalars(stmt.order_by(Weakness.impact_score.desc())).all()
    return {
        "weaknesses": [
            {
                "id": str(w.id), "title": w.title, "dimension": w.dimension,
                "description": w.description, "evidence": w.evidence,
                "competitor_comparison": w.competitor_comparison,
                "business_impact": w.business_impact,
                "impact_score": float(w.impact_score or 0),
                "effort_score": float(w.effort_score or 0),
                "recommended_solution": w.recommended_solution,
                "implementation_cost_qar": (
                    float(w.implementation_cost_qar) if w.implementation_cost_qar is not None else None
                ),
                "owner_agent_slug": w.owner_agent_slug, "priority": w.priority,
                "expected_outcome": w.expected_outcome,
                "verification_method": w.verification_method,
                "verification_metric": w.verification_metric,
                "status": w.status, "created_at": w.created_at.isoformat(),
                "complete": all([
                    w.title, w.description, w.evidence, w.competitor_comparison,
                    w.business_impact, w.recommended_solution, w.owner_agent_slug,
                    w.priority, w.expected_outcome, w.verification_method,
                ]),
            }
            for w in rows
        ],
        "required_fields": [
            "description", "evidence", "competitor_comparison", "business_impact",
            "recommended_solution", "implementation_cost", "responsible_agent", "priority",
            "expected_outcome", "verification_method",
        ],
    }


@router.post("/weaknesses/{weakness_id}/approve")
def approve_weakness(weakness_id: str, body: WeaknessDecision, request: Request, db: Db, biz: Biz,
                     me: Me):
    require_role("owner")(me)
    w = db.get(Weakness, uuid.UUID(weakness_id))
    if w is None or w.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "weakness not found")
    if body.owner_agent_slug:
        if body.owner_agent_slug not in AGENTS_BY_SLUG:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "unknown agent")
        w.owner_agent_slug = body.owner_agent_slug
    if body.implementation_cost_qar is not None:
        w.implementation_cost_qar = body.implementation_cost_qar
    w.status = "approved"
    audit(db, action="weakness.approved", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="weakness", entity_id=str(w.id), after={"note": body.note}, request=request)
    events.emit(db, business_id=biz.id, event_type="weakness.approved",
                message=f"{me.email} approved the fix for '{w.title[:140]}'",
                agent_slug=w.owner_agent_slug, data={"weakness_id": str(w.id)})
    db.commit()
    return {"id": str(w.id), "status": w.status, "owner_agent_slug": w.owner_agent_slug}


@router.post("/weaknesses/{weakness_id}/reject")
def reject_weakness(weakness_id: str, body: WeaknessDecision, request: Request, db: Db, biz: Biz,
                    me: Me):
    require_role("owner")(me)
    w = db.get(Weakness, uuid.UUID(weakness_id))
    if w is None or w.business_id != biz.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "weakness not found")
    w.status = "rejected"
    audit(db, action="weakness.rejected", business_id=biz.id, actor_type="user", actor_id=me.email,
          entity="weakness", entity_id=str(w.id), after={"note": body.note}, request=request)
    db.commit()
    return {"id": str(w.id), "status": w.status}


@router.get("/improvement")
def improvement(db: Db, biz: Biz):
    funnel = improvement_funnel(db, biz.id)
    exps = db.scalars(
        select(Experiment).where(Experiment.business_id == biz.id)
        .order_by(Experiment.created_at.desc()).limit(50)
    ).all()
    return {
        "funnel": funnel,
        "experiments": [
            {
                "id": str(e.id), "hypothesis": e.hypothesis, "action_taken": e.action_taken,
                "metric_key": e.metric_key, "baseline": e.baseline, "result": e.result,
                "verdict": e.verdict, "learning": e.learning,
                "weakness_id": str(e.weakness_id) if e.weakness_id else None,
                "started_at": e.started_at.isoformat() if e.started_at else None,
                "ended_at": e.ended_at.isoformat() if e.ended_at else None,
            }
            for e in exps
        ],
        "loop": ["Observe", "Analyse", "Identify weakness", "Research", "Recommend",
                 "Prioritise", "Approve", "Execute", "Measure", "Learn"],
    }


@router.post("/improvement/verify")
def verify(db: Db, biz: Biz, me: Me, min_days: int = Query(default=7, ge=0, le=365)):
    require_role("operator")(me)
    return {"verdicts": brain.verify_improvements(db, biz, min_days=min_days)}


@router.get("/improvement/metric/{metric_key}")
def metric_detail(metric_key: str, db: Db, biz: Biz, days: int = Query(default=90, le=400)):
    return metric_series(db, biz.id, metric_key, days=days)
