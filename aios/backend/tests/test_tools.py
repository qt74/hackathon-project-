"""Tool permissions, approval gates and fail-closed integrations.

These are the tests that matter most: they are the mechanical form of the
owner's rules. An agent may only touch the tools it holds, money and outbound
actions need an approved approval first, and a tool whose credential is absent
refuses rather than inventing a result.
"""
from __future__ import annotations

import asyncio
import uuid

import pytest

from app.agents.catalog import AGENTS_BY_SLUG
from app.agents.tools_spec import FORBIDDEN_FOR_AGENTS, TOOLS
from app.models import ActivityEvent, Agent, Approval
from app.tools import registry
from app.tools.registry import (
    ApprovalRequired,
    NotConfigured,
    ToolContext,
    ToolDenied,
    ToolError,
    call_tool,
)


def _ctx(db, business, slug: str | None = None, approval: Approval | None = None) -> ToolContext:
    agent_def = AGENTS_BY_SLUG[slug] if slug else None
    agent_row = db.query(Agent).filter_by(business_id=business.id, slug=slug).first() if slug else None
    return ToolContext(
        db=db, business=business, agent_row=agent_row, agent_def=agent_def,
        actor=slug or "system", approval=approval,
    )


def _run(coro):
    return asyncio.run(coro)


def _approval(db, business, kind: str, status: str = "approved") -> Approval:
    a = Approval(
        business_id=business.id, kind=kind, title=f"test {kind}", summary="",
        estimated_cost_qar=1.0, requested_by="test", status=status,
    )
    db.add(a)
    db.flush()
    return a


# --- the catalogue itself ---------------------------------------------------

def test_no_agent_holds_a_forbidden_tool():
    from app.agents.catalog import AGENTS

    for a in AGENTS:
        overlap = set(a.tools) & FORBIDDEN_FOR_AGENTS
        assert not overlap, f"{a.slug} must not hold {overlap}"


def test_every_granted_tool_exists_in_the_spec():
    from app.agents.catalog import AGENTS

    for a in AGENTS:
        for t in a.tools:
            assert t in TOOLS, f"{a.slug} grants unknown tool '{t}'"


def test_money_and_outbound_tools_declare_an_approval_kind():
    for name, spec in TOOLS.items():
        if spec.risk in ("money", "outbound") and spec.implemented:
            assert spec.approval_kind or name == "web.research", (
                f"'{name}' spends or reaches outward with no approval kind"
            )


# --- permission enforcement -------------------------------------------------

def test_agent_cannot_call_a_tool_it_does_not_hold(clean_db, business):
    ctx = _ctx(clean_db, business, "image-generator")
    assert "pricing.change" not in AGENTS_BY_SLUG["image-generator"].tools
    with pytest.raises(ToolDenied):
        _run(call_tool(ctx, "pricing.change", {"sku": "X", "new_price_qar": 1}))


def test_a_denied_tool_call_is_recorded_as_a_security_event(clean_db, business):
    ctx = _ctx(clean_db, business, "image-generator")
    with pytest.raises(ToolDenied):
        _run(call_tool(ctx, "pricing.change", {"sku": "X", "new_price_qar": 1}))
    clean_db.flush()
    ev = (
        clean_db.query(ActivityEvent)
        .filter_by(business_id=business.id, event_type="security.tool_denied")
        .all()
    )
    assert ev, "an attempt on an unheld tool must leave a trail"
    assert ev[-1].level == "error"
    assert ev[-1].data.get("tool") == "pricing.change"


def test_forbidden_tools_are_refused_even_with_no_agent_scope(clean_db, business):
    """`ctx.agent_def is None` is the system scope — still not a back door."""
    ctx = _ctx(clean_db, business)
    for name in sorted(FORBIDDEN_FOR_AGENTS):
        with pytest.raises(ToolDenied):
            _run(call_tool(ctx, name, {}))


def test_unknown_tool_is_an_error_not_a_silent_no_op(clean_db, business):
    with pytest.raises(ToolError):
        _run(call_tool(_ctx(clean_db, business), "tool.that.does.not.exist", {}))


def test_every_tool_call_is_recorded_on_the_context(clean_db, seeded):
    ctx = _ctx(clean_db, seeded, "content-manager")
    _run(call_tool(ctx, "metrics.read", {"metric_key": "revenue"}))
    assert ctx.calls and ctx.calls[-1]["tool"] == "metrics.read"
    assert ctx.calls[-1]["status"] == "ok"
    assert "ms" in ctx.calls[-1]


# --- approval gating --------------------------------------------------------

def test_image_generation_without_an_approval_raises_approval_required(clean_db, business):
    ctx = _ctx(clean_db, business, "image-generator")
    with pytest.raises(ApprovalRequired) as e:
        _run(call_tool(ctx, "content.generate_image", {"prompt": "stroller on marble"}))
    assert "generation_credits" in str(e.value)


def test_a_pending_approval_is_not_an_approval(clean_db, business):
    ap = _approval(clean_db, business, "generation_credits", status="pending")
    ctx = _ctx(clean_db, business, "image-generator", approval=ap)
    with pytest.raises(ApprovalRequired):
        _run(call_tool(ctx, "content.generate_image", {"prompt": "x"}))


def test_an_approval_for_a_different_kind_does_not_unlock_spending(clean_db, business):
    ap = _approval(clean_db, business, "publish")  # approved, but wrong kind
    ctx = _ctx(clean_db, business, "image-generator", approval=ap)
    with pytest.raises(ApprovalRequired):
        _run(call_tool(ctx, "content.generate_image", {"prompt": "x"}))


def test_with_approval_but_no_credential_it_refuses_instead_of_pretending(clean_db, business):
    """The honesty test: approved, but no API key, so no fabricated image."""
    ap = _approval(clean_db, business, "generation_credits")
    ctx = _ctx(clean_db, business, "image-generator", approval=ap)
    with pytest.raises(NotConfigured) as e:
        _run(call_tool(ctx, "content.generate_image", {"prompt": "x"}))
    assert "HIGGSFIELD_API_KEY" in str(e.value)


def test_publishing_needs_an_approval_then_a_credential(clean_db, business):
    ctx = _ctx(clean_db, business, "social-media-manager")
    with pytest.raises(ApprovalRequired):
        _run(call_tool(ctx, "content.publish", {"asset_id": str(uuid.uuid4())}))
    ap = _approval(clean_db, business, "publish")
    ctx2 = _ctx(clean_db, business, "social-media-manager", approval=ap)
    with pytest.raises(NotConfigured) as e:
        _run(call_tool(ctx2, "content.publish", {"asset_id": str(uuid.uuid4())}))
    assert "META_ACCESS_TOKEN" in str(e.value)


def test_price_change_needs_an_approval(clean_db, seeded):
    ctx = _ctx(clean_db, seeded, "pricing-analyst")
    with pytest.raises(ApprovalRequired):
        _run(call_tool(ctx, "pricing.change", {"sku": "EB-STR-001", "new_price_qar": 999}))


def test_price_change_is_refused_below_landed_cost(clean_db, seeded):
    from app.models import Product

    p = clean_db.query(Product).filter_by(business_id=seeded.id).first()
    ap = _approval(clean_db, seeded, "price_change")
    ctx = _ctx(clean_db, seeded, "pricing-analyst", approval=ap)
    with pytest.raises(ToolDenied) as e:
        _run(call_tool(ctx, "pricing.change", {"sku": p.sku, "new_price_qar": float(p.cost_qar) / 2}))
    assert "cost" in str(e.value).lower()


def test_an_approved_price_change_is_applied_and_audited(clean_db, seeded):
    from app.models import AuditLog, Product

    p = clean_db.query(Product).filter_by(business_id=seeded.id).first()
    new_price = round(float(p.cost_qar) * 3, 2)
    ap = _approval(clean_db, seeded, "price_change")
    ctx = _ctx(clean_db, seeded, "pricing-analyst", approval=ap)
    out = _run(call_tool(ctx, "pricing.change", {"sku": p.sku, "new_price_qar": new_price}))
    clean_db.flush()
    clean_db.refresh(p)
    assert float(p.price_qar) == new_price
    assert out.get("sku") == p.sku
    trail = clean_db.query(AuditLog).filter_by(business_id=seeded.id, action="price.changed").all()
    assert trail, "a price change must be in the audit log"


def test_web_research_is_off_unless_explicitly_enabled(clean_db, business, monkeypatch):
    monkeypatch.delenv("AIOS_ALLOW_WEB_RESEARCH", raising=False)
    slug = next(s for s, a in AGENTS_BY_SLUG.items() if "web.research" in a.tools)
    ctx = _ctx(clean_db, business, slug)
    with pytest.raises(NotConfigured) as e:
        _run(call_tool(ctx, "web.research", {"url": "https://example.invalid", "reason": "test"}))
    assert "AIOS_ALLOW_WEB_RESEARCH" in str(e.value)


# --- budget interaction -----------------------------------------------------

def test_a_money_tool_is_refused_once_the_budget_is_gone(clean_db, business):
    from app import budget

    budget.record(
        clean_db, business_id=business.id, agent_slug="image-generator",
        kind="generation", amount_qar=10_000.0, estimated=False, note="test burn",
    )
    clean_db.flush()
    ap = _approval(clean_db, business, "generation_credits")
    ctx = _ctx(clean_db, business, "image-generator", approval=ap)
    with pytest.raises(ToolDenied) as e:
        _run(call_tool(ctx, "content.generate_image", {"prompt": "x", "estimated_cost_qar": 5}))
    assert "budget" in str(e.value).lower()


# --- emergency stop ---------------------------------------------------------

def test_emergency_stop_blocks_every_tool(clean_db, seeded, monkeypatch):
    from app.config import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("EMERGENCY_STOP", "true")
    try:
        ctx = _ctx(clean_db, seeded, "content-manager")
        with pytest.raises(ToolDenied) as e:
            _run(call_tool(ctx, "metrics.read", {"metric_key": "revenue"}))
        assert "emergency stop" in str(e.value).lower()
    finally:
        monkeypatch.delenv("EMERGENCY_STOP", raising=False)
        get_settings.cache_clear()


# --- safe tools still work --------------------------------------------------

def test_safe_read_tools_need_no_approval(clean_db, seeded):
    ctx = _ctx(clean_db, seeded, "content-manager")
    out = _run(call_tool(ctx, "products.read", {}))
    assert out and isinstance(out, dict)


def test_content_draft_is_free_and_marked_unpublished(clean_db, seeded):
    ctx = _ctx(clean_db, seeded, "content-manager")
    out = _run(call_tool(ctx, "content.draft", {
        "kind": "caption", "title": "Winter sleep sacks",
        "body_en": "Soft, warm, and safe.", "body_ar": "ناعم ودافئ وآمن.",
    }))
    # A draft is work in progress inside the pipeline, never published.
    assert out.get("asset_id")
    assert out.get("stage") == "research", out
    assert out.get("status") != "published", out
