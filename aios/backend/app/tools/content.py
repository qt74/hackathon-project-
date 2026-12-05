"""The content factory's stage machine.

Research → Creative strategy → Script → Storyboard → Generation → Quality
review → Brand review → Owner approval → Publishing → Performance analysis.

Everything up to Generation is free and runs here. Generation, publishing and
advertising are gated: the stage machine will move an asset *to* the gate and
stop, creating the approval the owner has to decide on. Nothing is generated
or published without that decision.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..llm.pricing import media_cost_qar
from ..models import Approval, ContentAsset, Product

STAGES = [
    "research", "strategy", "script", "storyboard", "generation", "qa",
    "brand_review", "owner_approval", "publishing", "analysis", "done",
]

#: Which stage a kind of asset starts at and which stages it must pass.
KIND_PIPELINE: dict[str, list[str]] = {
    "caption": ["research", "strategy", "script", "qa", "brand_review", "owner_approval", "publishing", "analysis", "done"],
    "description": ["research", "strategy", "script", "qa", "brand_review", "done"],
    "image": ["research", "strategy", "storyboard", "generation", "qa", "brand_review", "owner_approval", "publishing", "analysis", "done"],
    "video": ["research", "strategy", "script", "storyboard", "generation", "qa", "brand_review", "owner_approval", "publishing", "analysis", "done"],
    "reel": ["research", "strategy", "script", "storyboard", "generation", "qa", "brand_review", "owner_approval", "publishing", "analysis", "done"],
    "story": ["research", "strategy", "storyboard", "generation", "qa", "brand_review", "owner_approval", "publishing", "analysis", "done"],
    "ad": ["research", "strategy", "script", "storyboard", "generation", "qa", "brand_review", "owner_approval", "publishing", "analysis", "done"],
    "graphic": ["research", "strategy", "storyboard", "generation", "qa", "brand_review", "owner_approval", "done"],
    "banner": ["research", "strategy", "storyboard", "generation", "qa", "brand_review", "owner_approval", "done"],
    "calendar": ["research", "strategy", "done"],
}

#: Stages that cost money and therefore cannot be entered without approval.
PAID_STAGES = {"generation", "publishing"}
STAGE_APPROVAL = {"generation": "generation_credits", "publishing": "publish"}

MEDIA_KIND = {"image": "image", "graphic": "image", "banner": "image",
              "video": "video", "reel": "video", "story": "video", "ad": "video"}


def quote(kind: str, units: int = 1) -> dict:
    media = MEDIA_KIND.get(kind)
    if media is None:
        return {"cost_qar": 0.0, "estimated": False, "basis": "no paid generation for this kind"}
    cost, estimated = media_cost_qar(media, units)
    return {
        "cost_qar": cost,
        "units": units,
        "estimated": estimated,
        "basis": f"{media} generation x{units}"
        + (" — rate is an unverified default, set it in pricing_overrides.json" if estimated else ""),
    }


def _approved_for(db: Session, business_id, asset, kind_needed: str):
    """The approved approval covering this asset at this stage, if there is one."""
    return db.scalars(
        select(Approval).where(
            Approval.business_id == business_id,
            Approval.kind == kind_needed,
            Approval.status == "approved",
            Approval.payload["asset_id"].astext == str(asset.id),
        )
    ).first()


def create_draft(ctx, args: dict) -> dict:
    """``content.draft`` implementation. Creates or advances an asset."""
    db: Session = ctx.db
    if args.get("asset_id"):
        asset = db.get(ContentAsset, uuid.UUID(args["asset_id"]))
        if asset is None or asset.business_id != ctx.business.id:
            raise ValueError("asset not found")
    else:
        kind = str(args.get("kind", "caption"))
        if kind not in KIND_PIPELINE:
            raise ValueError(f"unknown content kind '{kind}'. Valid: {sorted(KIND_PIPELINE)}")
        sku = args.get("product_sku")
        if sku:
            p = db.scalars(
                select(Product).where(Product.business_id == ctx.business.id, Product.sku == sku)
            ).first()
            if p is None:
                raise ValueError(f"unknown SKU '{sku}' — cannot brief content against it")
        asset = ContentAsset(
            business_id=ctx.business.id,
            kind=kind,
            title=str(args.get("title", "Untitled asset"))[:300],
            locale=str(args.get("locale", "en"))[:8],
            stage="research",
            status="in_progress",
            brief=args.get("brief") or {},
            product_sku=sku,
            campaign_id=uuid.UUID(args["campaign_id"]) if args.get("campaign_id") else None,
        )
        db.add(asset)
        db.flush()

    for field in ("body", "prompt", "storyboard", "qa", "brand_check"):
        if field in args:
            setattr(asset, field, args[field])
    if args.get("brief"):
        asset.brief = {**(asset.brief or {}), **args["brief"]}

    pipeline = KIND_PIPELINE[asset.kind]

    # Leaving a paid stage means the paid work has been done. It may only be
    # left once the owner has approved that stage for this asset, otherwise an
    # asset could walk through generation and publishing untouched by a human.
    if (args.get("stage") or args.get("advance")) and asset.stage in PAID_STAGES:
        if _approved_for(db, ctx.business.id, asset, STAGE_APPROVAL[asset.stage]) is None:
            from .registry import ApprovalRequired

            raise ApprovalRequired(
                STAGE_APPROVAL[asset.stage],
                f"'{asset.title}' is held at the {asset.stage} stage. "
                f"Approval {asset.approval_id} must be granted before it can move on; "
                f"no credits are spent and nothing is published until then.",
            )

    requested = args.get("stage")
    if requested:
        if requested not in pipeline:
            raise ValueError(f"stage '{requested}' is not in the pipeline for {asset.kind}: {pipeline}")
        asset.stage = requested
    elif args.get("advance"):
        i = pipeline.index(asset.stage)
        nxt = pipeline[min(i + 1, len(pipeline) - 1)]
        asset.stage = nxt

    gate = None
    if asset.stage in PAID_STAGES:
        kind_needed = STAGE_APPROVAL[asset.stage]
        q = quote(asset.kind, int(args.get("units", 1)))
        asset.cost_estimate_qar = q["cost_qar"]
        existing = _approved_for(db, ctx.business.id, asset, kind_needed)
        if existing is None:
            ap = Approval(
                business_id=ctx.business.id,
                kind=kind_needed,
                title=f"{asset.stage.replace('_',' ').title()}: {asset.title}",
                summary=(
                    f"{asset.kind} '{asset.title}' ({asset.locale}) is ready for "
                    f"{asset.stage}. Estimated cost {q['cost_qar']:.2f} QAR"
                    + (" (estimate, rate unverified)" if q["estimated"] else "")
                    + "."
                ),
                risk="medium" if asset.stage == "generation" else "high",
                estimated_cost_qar=q["cost_qar"],
                reversible=asset.stage == "generation",
                payload={"asset_id": str(asset.id), "kind": asset.kind, "quote": q},
                requested_by=ctx.slug,
                task_id=ctx.task.id if ctx.task else None,
                status="pending",
            )
            db.add(ap)
            db.flush()
            asset.approval_id = ap.id
            asset.status = "awaiting_approval"
            gate = {"approval_id": str(ap.id), "kind": kind_needed, "status": "pending"}
        else:
            asset.approval_id = existing.id
            gate = {"approval_id": str(existing.id), "kind": kind_needed, "status": "approved"}

    asset.updated_at = datetime.now(timezone.utc)
    db.flush()
    return {
        "asset_id": str(asset.id),
        "kind": asset.kind,
        "stage": asset.stage,
        "status": asset.status,
        "pipeline": pipeline,
        "next_stage": pipeline[min(pipeline.index(asset.stage) + 1, len(pipeline) - 1)],
        "gate": gate,
        "cost_estimate_qar": float(asset.cost_estimate_qar or 0),
        "note": (
            "Stopped at an approval gate — nothing is generated or published until the "
            "owner decides." if gate and gate["status"] == "pending" else None
        ),
    }
