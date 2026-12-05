"""Configuration and permission security scan.

Real checks against the live configuration and database — not a checklist the
model narrates. Used by the ``security-monitor`` agent and exposed at
``/api/system/security-scan`` for the owner.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..agents.catalog import AGENTS_BY_SLUG
from ..agents.tools_spec import FORBIDDEN_FOR_AGENTS, TOOLS
from ..config import get_settings
from ..models import Agent, Approval, AuditLog, SpendLedger, User

SEV_ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}


def run_scan(db: Session, business_id: uuid.UUID) -> dict:
    s = get_settings()
    f: list[dict] = []

    def add(sev, check, statement, fix, evidence=""):
        f.append({"severity": sev, "check": check, "statement": statement, "fix": fix,
                  "evidence": evidence})

    # --- configuration -------------------------------------------------
    if s.jwt_secret.startswith("dev-only"):
        add("critical" if s.env != "dev" else "medium", "jwt_secret",
            "JWT_SECRET is the built-in development value.",
            "Set JWT_SECRET to 32+ random bytes before any non-dev use.",
            f"env={s.env}")
    elif len(s.jwt_secret) < 32:
        add("high", "jwt_secret", "JWT_SECRET is shorter than 32 characters.",
            "Use at least 32 random characters.")
    if s.debug and s.env != "dev":
        add("high", "debug", "DEBUG is on outside development.", "Set DEBUG=false.")
    if "*" in s.cors_origins:
        add("high", "cors", "CORS allows any origin.",
            "List the exact frontend origins in CORS_ORIGINS.", s.cors_origins)
    if s.allow_bootstrap_owner:
        owners = db.scalar(select(func.count()).select_from(User).where(User.role == "owner")) or 0
        add("high" if owners else "info", "bootstrap",
            f"Owner bootstrap endpoint is enabled and {owners} owner account(s) exist.",
            "Set ALLOW_BOOTSTRAP_OWNER=false once the owner account exists.")
    if s.access_token_ttl_minutes > 24 * 60:
        add("medium", "token_ttl",
            f"Access tokens live for {s.access_token_ttl_minutes} minutes.",
            "Keep the token TTL at or under 24 hours.")
    if not s.hard_stop_on_budget:
        add("high", "budget_hard_stop",
            "Budget hard stop is disabled: paid work can exceed the limit.",
            "Set HARD_STOP_ON_BUDGET=true.")
    if s.scheduler_enabled:
        add("info", "scheduler", "Automated workflows are enabled.",
            "Review the enabled workflows and their cost caps.")
    if s.emergency_stop:
        add("info", "emergency_stop", "Emergency stop is engaged; no tool will run.",
            "Disengage it in System Settings when you want work to resume.")

    # --- agent permissions ---------------------------------------------
    rows = db.scalars(select(Agent).where(Agent.business_id == business_id)).all()
    for a in rows:
        held = set(a.tools or [])
        forbidden = held & FORBIDDEN_FOR_AGENTS
        if forbidden:
            add("critical", "agent_tools",
                f"Agent '{a.slug}' holds forbidden tool(s): {sorted(forbidden)}.",
                "Remove them from the catalogue and re-sync.")
        unknown = {t for t in held if t not in TOOLS}
        if unknown:
            add("high", "agent_tools",
                f"Agent '{a.slug}' references unknown tool(s): {sorted(unknown)}.",
                "Register the tool or remove it.")
        definition = AGENTS_BY_SLUG.get(a.slug)
        if definition and held != set(definition.tools):
            add("medium", "agent_drift",
                f"Agent '{a.slug}' tool list differs from the catalogue definition.",
                "Re-sync agents from the catalogue, or update the catalogue.",
                f"db={sorted(held)} catalogue={sorted(definition.tools)}")

    # --- users ----------------------------------------------------------
    users = db.scalars(select(User)).all()
    privileged = [u for u in users if u.role in ("owner", "admin")]
    if len(privileged) > 3:
        add("medium", "privileged_users",
            f"{len(privileged)} accounts hold owner or admin.",
            "Keep privileged accounts to the minimum and demote the rest.")
    for u in users:
        if not u.password_hash.startswith("pbkdf2_sha256$"):
            add("critical", "password_hash",
                f"User {u.email} has a password hash in an unexpected format.",
                "Force a password reset for that account.")

    # --- approvals / spend ---------------------------------------------
    stale_cutoff = datetime.now(timezone.utc) - timedelta(days=7)
    stale = db.scalars(
        select(Approval).where(
            Approval.business_id == business_id,
            Approval.status == "pending",
            Approval.created_at < stale_cutoff,
        )
    ).all()
    if stale:
        add("medium", "stale_approvals",
            f"{len(stale)} approval request(s) have been pending over 7 days.",
            "Decide or reject them so work is not silently blocked.")
    unapproved_spend = db.scalars(
        select(SpendLedger).where(
            SpendLedger.business_id == business_id,
            SpendLedger.kind.in_(["image", "video", "ads", "subscription"]),
            SpendLedger.approval_id.is_(None),
        )
    ).all()
    if unapproved_spend:
        add("critical", "unapproved_spend",
            f"{len(unapproved_spend)} paid ledger row(s) have no linked approval.",
            "Investigate immediately — paid work must always carry an approval id.")

    # --- audit ----------------------------------------------------------
    audit_rows = db.scalar(
        select(func.count()).select_from(AuditLog).where(AuditLog.business_id == business_id)
    ) or 0
    if audit_rows == 0:
        add("medium", "audit_log", "The audit log is empty.",
            "Verify audit writes are reaching the database.")

    f.sort(key=lambda x: SEV_ORDER.get(x["severity"], 9))
    # Every severity is always present, so a dashboard can render zeroes
    # instead of hiding a row that has no findings yet.
    counts: dict[str, int] = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for x in f:
        counts[x["severity"]] = counts.get(x["severity"], 0) + 1
    return {
        "scanned_at": datetime.now(timezone.utc).isoformat(),
        "environment": s.env,
        "findings": f,
        "counts": counts,
        "passed": not any(x["severity"] in ("critical", "high") for x in f),
        "checks_run": [
            "jwt_secret", "debug", "cors", "bootstrap", "token_ttl", "budget_hard_stop",
            "scheduler", "emergency_stop", "agent_tools", "agent_drift", "privileged_users",
            "password_hash", "stale_approvals", "unapproved_spend", "audit_log",
        ],
    }
