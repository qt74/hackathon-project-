# Security

This page states what the system enforces in code, where that code is, and
which test proves it. Claims without a mechanism behind them do not belong
here.

## Identity and access

- Passwords: PBKDF2-HMAC-SHA256, 600,000 rounds, per-user salt
  (`backend/app/security.py`). No password is ever logged or returned.
- Sessions: JWT, HS256, signed with `JWT_SECRET`, expiring after
  `ACCESS_TOKEN_TTL_MINUTES`. A token signed with another secret is rejected
  (`tests/test_security.py`).
- Roles: `viewer < analyst < operator < admin < owner`, checked per endpoint
  by `require_role`. Money, agent permissions, approvals and system settings
  are `owner` only.
- `POST /api/auth/bootstrap` creates the first owner and then refuses
  forever. Set `ALLOW_BOOTSTRAP_OWNER=false` once that account exists; the
  security scan reports it as `high` while it is still on.
- Login failures are audited (`auth.login_failed`), with the IP, and show up
  in `GET /api/audit`.

## What an agent may never do

`FORBIDDEN_FOR_AGENTS` in `backend/app/agents/tools_spec.py` is checked
**before** the tool catalogue is consulted, so a forbidden name cannot be
disguised as an unknown tool. No agent may:

- change its own or another agent's permissions;
- read or write secrets, environment variables or the credential store;
- modify production code or deploy anything;
- delete the audit log.

Attempting any of these raises `ToolDenied`, is written to the audit log, and
fails the run. `tests/test_tools.py` and `tests/test_security.py` cover it.

## Human approval, enforced in the backend

Ten classes of action cannot happen without an owner decision:

`spend`, `subscription`, `generation_credits`, `publish`, `ads`,
`price_change`, `external_comms`, `production_change`, `data_delete`,
`share_sensitive`.

A tool in one of these classes raises `ApprovalRequired`; the API answers
`402` with the approval id. The content pipeline additionally refuses to leave
the `generation` or `publishing` stage unless an **approved** approval exists
that names that specific asset — advancing a stage is not a loophole
(`backend/app/tools/content.py`, proven in `tests/test_tools.py`).

An approval can be decided exactly once. A paid ledger row with no linked
approval is a `critical` finding in the security scan.

## Money

- Daily and monthly limits, both enforced before work starts.
- `HARD_STOP_ON_BUDGET=true` refuses paid work at the limit rather than
  warning. Resuming is an explicit owner action.
- Per-workflow cost caps and per-day run caps.
- Every charge lands in `spend_ledger` with its agent, task, provider, tokens,
  approval id and an `estimated` flag.
- `POST /api/system/emergency-stop?engage=true` refuses every tool call at
  once.

## Data

- One `business_id` on every tenant table; queries are scoped by it.
- Customer personal data is not stored by any part of this system. Memory
  documents carry a `data_quality` label and a source; the memory page says
  plainly that names, phone numbers and addresses do not belong there.
- Secrets live in the environment only. They are never written to the
  `integrations` table, never returned by the API, and every credential field
  on `Settings` is declared `repr=False`, so a traceback or a log line cannot
  carry one.
- `audit_log` records actor, action, entity, before/after and IP for every
  state change, including account-level events with no business attached.

## Honesty as a safety property

The spec this was built to forbids fabrication, and that is enforced rather
than requested:

- Missing credential → `501 not_configured`, never a pretend success.
- No provider key → the deterministic offline engine runs, and its output is
  marked `simulated: true` with confidence `0.0`.
- Every number carries `data_quality`: `actual`, `estimate`, `target`,
  `unavailable` or `seed_sample`. Demonstration data is labelled
  `seed_sample` everywhere it appears.
- Competitive scores are computed only from evidenced, in-date observations;
  anything else is excluded and counted openly beside the total.

## The scan

`GET /api/system/security-scan` (owner only) runs fifteen real checks against
the live configuration and database — dev JWT secret, debug outside dev,
wildcard CORS, bootstrap still open, long token TTL, budget hard stop off,
scheduler state, emergency stop, forbidden or unknown agent tools, agent
permission drift from the catalogue, too many privileged accounts, unexpected
password hash formats, stale approvals, unapproved paid spend, and an empty
audit log. It returns findings with severity, evidence and a fix, and counts
for all four severities so a dashboard can show zeroes honestly.

## Before you expose this to the internet

1. `JWT_SECRET` — 32+ random bytes.
2. `ALLOW_BOOTSTRAP_OWNER=false`.
3. `DEBUG=false`, `ENV=prod` (the app refuses to start otherwise).
4. `CORS_ORIGINS` — exact origins, never `*`.
5. TLS in front of both services; the API sets no cookies and expects the
   `Authorization` header.
6. Run the security scan and clear every `critical` and `high` finding.
7. Keep `HARD_STOP_ON_BUDGET=true`.
