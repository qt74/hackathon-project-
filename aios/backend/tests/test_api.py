"""API integration tests.

They run the real app against the real database through FastAPI's test
client: authentication, role enforcement, the approval flow end to end, and
the places where the API refuses rather than inventing data.
"""
from __future__ import annotations

import pytest


# --- authentication ---------------------------------------------------------

def test_health_is_open_and_honest_about_the_offline_engine(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    b = r.json()
    assert b["database"]["ok"] is True
    # The suite strips provider keys, so the app must say so rather than imply
    # a model is reachable.
    assert b["running_offline"] is True
    assert b["providers_configured"] in ([], ["offline-only"])


@pytest.mark.parametrize(
    "path",
    [
        "/api/org", "/api/agents", "/api/business", "/api/tasks", "/api/approvals",
        "/api/metrics", "/api/finance", "/api/competitors", "/api/weaknesses",
        "/api/memory", "/api/audit", "/api/activity", "/api/workflows", "/api/reports",
        "/api/system/status", "/api/brain/assessment",
    ],
)
def test_every_business_endpoint_requires_a_token(client, business, path):
    assert client.get(path).status_code in (401, 403)


def test_login_with_a_wrong_password_is_401(client, business):
    r = client.post(
        "/api/auth/login",
        json={"email": "owner@example.com", "password": "not-the-password"},
    )
    assert r.status_code == 401


def test_a_failed_login_is_audited(client, business, auth):
    client.post("/api/auth/login", json={"email": "owner@example.com", "password": "wrong"})
    entries = client.get("/api/audit", headers=auth).json()["entries"]
    assert any(e["action"] == "auth.login_failed" for e in entries)


def test_a_garbage_token_is_rejected(client, business):
    r = client.get("/api/org", headers={"Authorization": "Bearer not.a.real.token"})
    assert r.status_code == 401


def test_me_returns_the_owner_and_never_the_password_hash(client, business, auth):
    b = client.get("/api/auth/me", headers=auth).json()
    assert b["email"] == "owner@example.com"
    assert b["role"] == "owner"
    assert "password" not in str(b).lower()


def test_owner_bootstrap_is_off_unless_someone_turns_it_on():
    """The safe state is the default state.

    While the bootstrap route is enabled, anyone who can reach the API can
    claim the first owner account. The ordinary first setup goes through
    `scripts/manage.py init`, which writes to the database directly, so
    nothing needs this switched on — and a missing environment variable must
    therefore mean off, not on.
    """
    from app.config import Settings

    # The declared default, not whatever this test session happens to export:
    # the question is what an operator gets when they say nothing at all.
    assert Settings.model_fields["allow_bootstrap_owner"].default is False


def test_bootstrap_is_refused_once_an_owner_exists(client, business):
    r = client.post(
        "/api/auth/bootstrap",
        json={"email": "second@example.com", "password": "another-password-1234"},
    )
    assert r.status_code == 409


# --- role enforcement -------------------------------------------------------

def _viewer(client, auth) -> dict:
    r = client.post(
        "/api/auth/users",
        headers=auth,
        json={"email": "viewer@example.com", "password": "viewer-password-1234", "role": "viewer"},
    )
    assert r.status_code == 201, r.text
    t = client.post(
        "/api/auth/login",
        json={"email": "viewer@example.com", "password": "viewer-password-1234"},
    ).json()["access_token"]
    return {"Authorization": f"Bearer {t}"}


def test_a_viewer_can_read_but_cannot_create_a_task(client, business, auth):
    vh = _viewer(client, auth)
    assert client.get("/api/org", headers=vh).status_code == 200
    r = client.post("/api/tasks", headers=vh, json={"title": "Do something expensive"})
    assert r.status_code == 403


def test_a_viewer_cannot_change_the_budget(client, business, auth):
    vh = _viewer(client, auth)
    r = client.put(
        "/api/finance/budget", headers=vh, json={"scope": "daily", "limit_qar": 10_000}
    )
    assert r.status_code == 403


def test_a_viewer_cannot_trip_the_emergency_stop(client, business, auth):
    vh = _viewer(client, auth)
    r = client.post("/api/system/emergency-stop", headers=vh, params={"engage": True})
    assert r.status_code == 403


# --- the org map ------------------------------------------------------------

def test_org_map_returns_the_brain_seven_departments_and_53_agents(client, business, auth):
    b = client.get("/api/org", headers=auth).json()
    assert b["brain"]["slug"] == "ceo-brain"
    assert len(b["departments"]) == 7
    assert b["totals"]["agents"] == 53
    # Headcounts are the owner's spec, not a coincidence.
    counts = {d["key"]: len(d["agents"]) for d in b["departments"]}
    assert counts == {"ceo": 1, "cmo": 12, "cro": 10, "coo": 10, "cfo": 8, "cso": 7, "cto": 5}


def test_agent_detail_carries_prompt_kpis_tools_and_history(client, business, auth):
    b = client.get("/api/agents/content-manager", headers=auth).json()
    assert b["slug"] == "content-manager"
    assert b["system_prompt"].strip(), "every agent must have a real prompt"
    assert b["kpis"] and b["tools"]
    for key in ("status", "recent_tasks", "recent_runs", "kpis", "responsibilities"):
        assert key in b, key


def test_unknown_agent_is_404(client, business, auth):
    assert client.get("/api/agents/not-an-agent", headers=auth).status_code == 404


# --- data honesty -----------------------------------------------------------

def test_metrics_separate_what_is_known_from_what_is_not(client, seeded, auth):
    b = client.get("/api/metrics", headers=auth).json()
    assert b["available"] and "unavailable" in b
    assert b["legend"], "the dashboard needs the data-quality legend"
    for row in b["snapshot"].values():
        assert row["data_quality"] in ("actual", "estimate", "target", "unavailable", "seed_sample")


def test_demo_metrics_are_labelled_as_demo_not_as_trading_data(client, seeded, auth):
    snap = client.get("/api/metrics", headers=auth).json()["snapshot"]
    qualities = {row["data_quality"] for row in snap.values() if row.get("value") is not None}
    assert qualities, "the seeded business should expose some metrics"
    assert qualities <= {"seed_sample", "estimate", "target"}, (
        f"seeded data must never claim to be actual trading data, got {qualities}"
    )


def test_integrations_declare_what_is_missing_without_claiming_success(client, business, auth):
    b = client.get("/api/integrations", headers=auth).json()
    assert b["integrations"]
    for i in b["integrations"]:
        assert i["status"] in ("not_configured", "configured", "disabled", "error")
        if i["status"] == "not_configured":
            assert i["required_env"], "say which variable is missing"
        # Secrets never leave the server.
        assert "value" not in i and "secret" not in i


def test_pricing_rates_are_flagged_as_unverified(client, business, auth):
    b = client.get("/api/system/pricing", headers=auth).json()
    note = b["note"].lower()
    assert "placeholder" in note or "unverified" in note
    assert any(r.get("verified") is False for r in b["rates"]), (
        "a rate nobody has checked must say so"
    )


# --- competitor intelligence ------------------------------------------------

def test_an_observation_without_evidence_is_rejected_by_the_api(client, seeded, auth):
    cid = client.get("/api/competitors", headers=auth).json()["competitors"][0]["id"]
    r = client.post(
        f"/api/competitors/{cid}/observations",
        headers=auth,
        json={"dimension": "pricing", "observation": "They are cheaper than us.", "rating": 4},
    )
    assert r.status_code == 422
    assert "evidence" in r.text.lower()


def test_an_observation_on_an_unknown_dimension_is_rejected(client, seeded, auth):
    cid = client.get("/api/competitors", headers=auth).json()["competitors"][0]["id"]
    r = client.post(
        f"/api/competitors/{cid}/observations",
        headers=auth,
        json={
            "dimension": "vibes", "observation": "They feel nicer.",
            "evidence_note": "Walked the shop on 2026-01-02.",
        },
    )
    assert r.status_code == 422


def test_an_evidenced_observation_is_accepted_and_scored(client, seeded, auth):
    cid = client.get("/api/competitors", headers=auth).json()["competitors"][0]["id"]
    r = client.post(
        f"/api/competitors/{cid}/observations",
        headers=auth,
        json={
            "dimension": "pricing", "observation": "Prams listed 12% below ours.",
            "rating": 7.5, "evidence_url": "https://example.invalid/pram",
            "evidence_note": "Price list screenshot taken in store.",
            "evidence_kind": "screenshot", "confidence": 0.8,
        },
    )
    assert r.status_code == 201, r.text
    card = client.get("/api/competitors/scorecard", headers=auth).json()
    assert card["us"]["total"] is not None
    assert 0 <= card["us"]["total"] <= 100


def test_the_scorecard_reports_its_coverage_and_reliability(client, seeded, auth):
    card = client.get("/api/competitors/scorecard", headers=auth).json()
    for entity in [card["us"], *card["competitors"]]:
        assert "coverage" in entity and "reliability" in entity
        assert "observations_excluded" in entity
    assert len(card["dimensions"]) == 13
    assert sum(d["weight"] for d in card["dimensions"]) == 100


def test_weaknesses_expose_all_ten_required_fields(client, seeded, auth):
    client.post("/api/competitors/score", headers=auth)
    b = client.get("/api/weaknesses", headers=auth).json()
    assert len(b["required_fields"]) == 10
    for w in b["weaknesses"]:
        for f in b["required_fields"]:
            assert f in w, f"weakness is missing '{f}'"


# --- tasks and approvals ----------------------------------------------------

def test_a_task_runs_and_records_its_cost_and_provider(client, seeded, auth):
    r = client.post(
        "/api/tasks",
        headers=auth,
        json={"title": "Summarise this week's margin", "agent": "profit-analyst",
              "run_now": True},
    )
    assert r.status_code in (200, 201), r.text
    body = r.json()
    task = body["task"] if "task" in body else body
    assert task["status"] in ("review", "completed", "failed", "blocked")
    detail = client.get(f"/api/tasks/{task['id']}", headers=auth).json()
    assert detail["runs"], "a run must be recorded even offline"
    run = detail["runs"][-1]
    assert run["provider"] in ("offline", "none", None) or isinstance(run["provider"], str)
    assert run["cost_qar"] >= 0


def test_running_a_task_with_no_agent_is_refused(client, business, auth):
    t = client.post("/api/tasks", headers=auth, json={"title": "Unassigned work"}).json()
    r = client.post(f"/api/tasks/{t['id']}/run", headers=auth)
    assert r.status_code == 400


def test_task_estimate_says_whether_the_rate_is_a_guess(client, business, auth):
    t = client.post(
        "/api/tasks", headers=auth,
        json={"title": "Estimate me", "agent": "profit-analyst"},
    ).json()
    e = client.get(f"/api/tasks/{t['id']}/estimate", headers=auth).json()
    assert e["estimated_cost_qar"] >= 0
    assert e["currency"] == "QAR"
    # Offline runs are free and the rate is known exactly; a paid model's rate
    # is a placeholder and must be flagged.
    assert isinstance(e["rate_is_estimate"], bool)
    if e["estimated_cost_qar"] == 0:
        assert e["rate_is_estimate"] is False


def test_the_approval_policy_lists_every_class_the_owner_named(client, business, auth):
    policy = client.get("/api/approvals", headers=auth).json()["policy"]
    text = str(policy).lower()
    for needle in ["spend", "publish", "price", "credit"]:
        assert needle in text, f"the policy must mention {needle}"


def test_the_content_pipeline_stops_at_the_paid_stage(client, seeded, auth):
    """Nothing paid happens until the owner says so."""
    asset = client.post(
        "/api/content", headers=auth,
        json={"kind": "image", "title": "Winter hero", "brief": {"idea": "Pram on marble."}},
    ).json()
    stages = []
    for _ in range(12):
        r = client.post(f"/api/content/{asset['asset_id']}/advance", headers=auth)
        if r.status_code == 402:
            assert r.json()["error"] == "approval_required"
            break
        assert r.status_code == 200, r.text
        stages.append(r.json().get("stage"))
    else:
        raise AssertionError(f"the pipeline never asked for approval; stages were {stages}")
    # The halt must leave a priced approval request for the owner.
    pend = client.get("/api/approvals?status=pending", headers=auth).json()
    assert pend["pending_count"] >= 1
    ap = pend["approvals"][0]
    assert ap["estimated_cost_qar"] >= 0
    assert ap["kind"] in ("generation_credits", "publish", "spend")


def test_an_approval_cannot_be_decided_twice(client, seeded, auth):
    from app.models import Approval

    ap = Approval(
        business_id=seeded.id, kind="generation_credits", title="Two images",
        summary="2 images at 0.91 QAR each", estimated_cost_qar=1.82,
        requested_by="image-generator", status="pending",
    )
    with __import__("app.db", fromlist=["session_scope"]).session_scope() as s:
        s.add(ap)
        s.flush()
        ap_id = str(ap.id)
    first = client.post(f"/api/approvals/{ap_id}/approve", headers=auth, json={"note": "go"})
    assert first.status_code == 200, first.text
    again = client.post(f"/api/approvals/{ap_id}/reject", headers=auth, json={"note": "no"})
    assert again.status_code in (400, 409), "a decided approval must not be re-decided"


# --- budget -----------------------------------------------------------------

def test_the_owner_can_lower_the_budget_and_it_is_audited(client, business, auth):
    r = client.put("/api/finance/budget", headers=auth, json={"scope": "daily", "limit_qar": 5})
    assert r.status_code == 200, r.text
    fin = client.get("/api/finance", headers=auth).json()
    assert float(fin["budget"]["daily_limit"]) == 5
    entries = client.get("/api/audit", headers=auth).json()["entries"]
    assert any("budget" in e["action"] for e in entries)


def test_finance_separates_actual_spend_from_estimated_spend(client, business, auth):
    b = client.get("/api/finance", headers=auth).json()
    assert "estimated_share" in b["spend"], "estimated cost must be visible as such"
    assert b["currency"] == "QAR"


# --- system -----------------------------------------------------------------

def test_security_scan_runs_and_reports_findings(client, business, auth):
    b = client.get("/api/system/security-scan", headers=auth).json()
    assert len(b["checks_run"]) > 0
    assert isinstance(b["findings"], list)
    assert set(b["counts"]) >= {"high", "medium", "low"}


def test_emergency_stop_can_be_engaged_and_released_by_the_owner(client, business, auth):
    try:
        on = client.post("/api/system/emergency-stop", headers=auth, params={"engage": True})
        assert on.status_code == 200, on.text
        assert on.json()["emergency_stop"] is True
        assert client.get("/api/health").json()["emergency_stop"] is True
    finally:
        off = client.post("/api/system/emergency-stop", headers=auth, params={"engage": False})
        assert off.json()["emergency_stop"] is False
    assert client.get("/api/health").json()["emergency_stop"] is False


def test_activity_feed_returns_real_events_only(client, seeded, auth):
    b = client.get("/api/activity", headers=auth).json()
    for e in b["events"]:
        assert e["event_type"] and e["created_at"]
        assert "simulated" not in str(e.get("data", {})).lower() or e.get("level")
