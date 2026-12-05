"""Security properties.

Password handling, token handling, tenant isolation, secret hygiene and the
rule that an agent may not widen its own permissions or touch production code.
"""
from __future__ import annotations

import time

import jwt
import pytest

from app import security
from app.config import get_settings


# --- passwords --------------------------------------------------------------

def test_password_hashes_are_salted_and_not_reversible():
    a = security.hash_password("the-same-password")
    b = security.hash_password("the-same-password")
    assert a != b, "two hashes of one password must differ (per-hash salt)"
    assert "the-same-password" not in a
    assert a.startswith("pbkdf2_sha256$")
    iterations = int(a.split("$")[1])
    assert iterations >= 100_000, "too few rounds to be worth anything"
    assert security.verify_password("the-same-password", a)
    assert security.verify_password("the-same-password", b)


def test_verify_rejects_the_wrong_password_and_malformed_hashes():
    h = security.hash_password("correct-horse")
    assert not security.verify_password("wrong-horse", h)
    for junk in ("", "not-a-hash", "pbkdf2_sha256$x$y$z", "$$$"):
        assert not security.verify_password("correct-horse", junk)


# --- tokens -----------------------------------------------------------------

def test_a_token_carries_the_role_and_expires(clean_db, business):
    from app.models import User

    u = clean_db.query(User).filter_by(email="owner@example.com").first()
    tok = security.create_access_token(u)
    claims = security.decode_token(tok)
    assert claims["role"] == "owner"
    assert claims["exp"] > time.time()
    assert "password" not in claims and "password_hash" not in claims


def test_a_token_signed_with_another_secret_is_rejected(clean_db, business):
    from app.models import User

    u = clean_db.query(User).filter_by(email="owner@example.com").first()
    forged = jwt.encode(
        {"sub": str(u.id), "role": "owner", "exp": int(time.time()) + 600},
        "a-different-secret-entirely",
        algorithm="HS256",
    )
    with pytest.raises(Exception):
        security.decode_token(forged)


def test_an_expired_token_is_rejected(clean_db, business):
    s = get_settings()
    expired = jwt.encode(
        {"sub": "whoever", "role": "owner", "exp": int(time.time()) - 10},
        s.jwt_secret,
        algorithm="HS256",
    )
    with pytest.raises(Exception):
        security.decode_token(expired)


def test_an_unsigned_token_is_rejected(clean_db, business):
    none_alg = jwt.encode({"sub": "x", "role": "owner"}, "", algorithm="none")
    with pytest.raises(Exception):
        security.decode_token(none_alg)


def test_the_role_ladder_is_ordered():
    for low, high in [
        ("viewer", "analyst"), ("analyst", "operator"),
        ("operator", "admin"), ("admin", "owner"),
    ]:
        assert security.ROLE_ORDER.index(low) < security.ROLE_ORDER.index(high)


# --- agents and their limits ------------------------------------------------

def test_no_agent_can_grant_permissions_or_deploy_code():
    from app.agents.catalog import AGENTS
    from app.agents.tools_spec import FORBIDDEN_FOR_AGENTS

    assert {"permissions.grant", "code.deploy", "secrets.read"} <= FORBIDDEN_FOR_AGENTS
    for a in AGENTS:
        assert not (set(a.tools) & FORBIDDEN_FOR_AGENTS)


def test_the_house_rules_state_the_owner_decides_and_nothing_is_fabricated():
    from app.agents.prompts import HOUSE_RULES

    text = HOUSE_RULES.lower()
    assert "never" in text and "fabricat" in text
    assert "owner" in text
    assert "injection" in text or "treat retrieved" in text


def test_every_agent_prompt_contains_its_refusals():
    from app.agents.catalog import AGENTS
    from app.agents.prompts import build_system_prompt

    for a in AGENTS:
        p = build_system_prompt(a)
        assert "## You refuse to" in p, f"{a.slug} has no refusals"
        assert "fabricat" in p.lower(), f"{a.slug} does not carry the no-fabrication rule"


def test_a_code_proposal_is_a_proposal_not_a_deployment(clean_db, business):
    import asyncio

    from app.agents.catalog import AGENTS_BY_SLUG
    from app.tools.registry import ToolContext, call_tool

    slug = next((s for s, a in AGENTS_BY_SLUG.items() if "code.propose" in a.tools), None)
    if slug is None:
        pytest.skip("no agent holds code.propose in this build")
    ctx = ToolContext(
        db=clean_db, business=business, agent_def=AGENTS_BY_SLUG[slug], actor=slug
    )
    out = asyncio.run(call_tool(ctx, "code.propose", {
        "title": "Add an index on metrics", "patch": "-- a diff would go here",
        "rationale": "Metric reads are slow.",
    }))
    assert out.get("applied") in (False, None), "a proposal must never apply itself"


# --- tenant isolation -------------------------------------------------------

def test_one_business_cannot_read_another_businesss_rows(clean_db, business):
    """Every query in the app is scoped by business_id; prove the scope works."""
    import asyncio

    from app.memory import store
    from app.models import Business

    other = Business(slug="other-shop", name="Other Shop", market="QA", currency="QAR")
    clean_db.add(other)
    clean_db.flush()
    asyncio.run(store.write_doc(
        clean_db, business_id=other.id, kind="note", title="Their secret",
        body="A margin number that belongs to the other shop.",
    ))
    mine = asyncio.run(store.search(
        clean_db, business_id=business.id, query="margin number other shop"
    ))
    assert all("Their secret" != h["title"] for h in mine)
    theirs = asyncio.run(store.search(
        clean_db, business_id=other.id, query="margin number other shop"
    ))
    assert any(h["title"] == "Their secret" for h in theirs)


def test_a_token_for_one_business_cannot_read_another(client, business, auth):
    from app.models import Business

    other = Business(slug="other-shop", name="Other Shop", market="QA", currency="QAR")
    from app.db import session_scope

    with session_scope() as s:
        s.add(other)
    b = client.get("/api/business", headers=auth).json()
    assert b["slug"] == "elegant-baby", "the token must resolve to its own business"


# --- secret hygiene ---------------------------------------------------------

def test_no_secret_is_stored_in_the_integrations_table(clean_db, business):
    from app.models import Integration

    for i in clean_db.query(Integration).filter_by(business_id=business.id).all():
        blob = f"{i.required_env} {i.capabilities} {i.cost_model}".lower()
        for word in ("sk-", "bearer ", "password=", "secret="):
            assert word not in blob
        assert not hasattr(i, "api_key")


def test_the_settings_object_never_prints_its_secrets():
    s = get_settings()
    text = repr(s) + str(s)
    for secret in (s.jwt_secret, s.database_url):
        if secret:
            assert secret not in text, "a credential must not appear in a repr"


def test_the_security_scan_flags_a_weak_jwt_secret(clean_db, business, monkeypatch):
    from app.tools.security_scan import run_scan

    get_settings.cache_clear()
    monkeypatch.setenv("JWT_SECRET", "short")
    try:
        res = run_scan(clean_db, business.id)
        assert any(f["check"] == "jwt_secret" for f in res["findings"])
        assert res["passed"] is False
    finally:
        monkeypatch.setenv("JWT_SECRET", "test-secret-that-is-long-enough-for-the-tests-xx")
        get_settings.cache_clear()


def test_the_security_scan_flags_bootstrap_left_open(clean_db, business):
    from app.tools.security_scan import run_scan

    res = run_scan(clean_db, business.id)
    assert any(f["check"] == "bootstrap" for f in res["findings"]), (
        "an open bootstrap endpoint with an owner already created is a finding"
    )
    for f in res["findings"]:
        assert f["fix"], "every finding must say how to fix it"
        assert f["severity"] in ("critical", "high", "medium", "low")


# --- audit ------------------------------------------------------------------

def test_an_audited_action_records_who_what_and_when(clean_db, business):
    from app.models import AuditLog

    security.audit(
        clean_db, action="test.action", business_id=business.id, actor_type="user",
        actor_id="owner@example.com", entity="thing", entity_id="1",
        before={"a": 1}, after={"a": 2},
    )
    clean_db.flush()
    row = clean_db.query(AuditLog).filter_by(action="test.action").first()
    assert row.actor_id == "owner@example.com"
    assert row.before == {"a": 1} and row.after == {"a": 2}
    assert row.created_at


def test_outside_dev_the_app_refuses_a_placeholder_secret_or_a_wildcard_origin():
    """These two cannot be left to a scan read after the fact.

    Anyone holding JWT_SECRET can forge a token for any account, and a
    wildcard origin lets any site on the internet make authenticated calls
    from a signed-in browser. Outside dev, both refuse to start.
    """
    from app.config import Settings

    good = dict(
        env="prod", debug=False, allow_bootstrap_owner=False,
        jwt_secret="a" * 64, cors_origins="https://os.example.com",
    )
    assert Settings(**good).validate_runtime() == []

    placeholder = Settings(**{**good, "jwt_secret": "change-me-run-openssl-rand-hex-32-x"})
    assert any("placeholder" in p for p in placeholder.validate_runtime())

    short = Settings(**{**good, "jwt_secret": "too-short"})
    assert any("32 characters" in p for p in short.validate_runtime())

    wildcard = Settings(**{**good, "cors_origins": "*"})
    assert any("never" in p for p in wildcard.validate_runtime())

    empty = Settings(**{**good, "cors_origins": ""})
    assert any("at least one exact origin" in p for p in empty.validate_runtime())

    # In dev none of this is fatal: the built-in values are what make a
    # checkout run with no configuration at all.
    assert Settings(env="dev", jwt_secret="dev-only-x", cors_origins="*").validate_runtime() == []
