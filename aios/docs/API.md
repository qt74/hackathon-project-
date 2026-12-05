# API

Base path `/api`. The interactive specification is served by the backend at
`/api/openapi.json`; this page is the narrative version — what each group is
for, how authentication and the refusal codes work, and what the live stream
sends.

## Authentication

```
POST /api/auth/login   {"email": "...", "password": "..."}
  -> {"access_token": "<jwt>", "token_type": "bearer", "user": {...}}
```

Send it on every other call as `Authorization: Bearer <jwt>`. Tokens are
HS256, signed with `JWT_SECRET`, and expire after
`ACCESS_TOKEN_TTL_MINUTES` (12 hours by default).

`POST /api/auth/bootstrap` creates the first owner. It is refused once any
owner exists, and refused entirely when `ALLOW_BOOTSTRAP_OWNER=false` — which
is the default, and the correct setting for every environment. Create the
owner with `scripts/manage.py init` instead; it does not go through this
route.

### Roles

`viewer < analyst < operator < admin < owner`. A role inherits everything
below it. Reads are generally `viewer`; running work is `operator`; money,
agent permissions, system settings and approvals are `owner`.

## What a refusal means

The system refuses in specific, machine-readable ways rather than returning a
plausible-looking success.

| Status | Body `error` | Meaning |
|---|---|---|
| `401` | — | No token, an expired token, or bad credentials. |
| `403` | `tool_denied` | The agent does not hold that tool, or no agent may. |
| `403` | — | Your role is below the one the endpoint needs. |
| `402` | `approval_required` | The action is in an approval class. An approval row was created; decide it and retry. |
| `409` | — | Budget exhausted, emergency stop engaged, workflow disabled or past its daily cap. |
| `422` | `validation_error` | The body failed validation; `detail` lists the fields. |
| `501` | `not_configured` | A real integration or credential is missing. **Nothing is faked in its place.** |

`501` is the one worth internalising: with no provider key the system does not
invent an answer, it tells you which credential is missing and which endpoint
needed it.

## The live stream

```
GET /api/activity/stream      (Server-Sent Events, Bearer token required)
```

Each frame is `event: <name>` + `data: <json>`. Names mirror the audit
actions: `agent.started`, `agent.completed`, `task.created`,
`workflow.started`, `workflow.halted`, `approval.requested`, `brain.reviewed`
and so on. Because an SSE connection needs an `Authorization` header, the
frontend reads it with `fetch` and parses frames by hand rather than using
`EventSource` — this also keeps the token out of URLs and server logs.

Every event is also persisted, so `GET /api/activity` returns the same history
after a reconnect; nothing on screen is decorative.

## Endpoints

### auth

| Method | Path | What it does |
|---|---|---|
| `POST` | `/api/auth/bootstrap` | Create the first owner and configure the business. |
| `POST` | `/api/auth/login` | Login |
| `GET` | `/api/auth/me` | Me |
| `GET` | `/api/auth/users` | List Users |
| `POST` | `/api/auth/users` | Invite |

### data

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/campaigns` | List Campaigns |
| `POST` | `/api/campaigns` | Create Campaign |
| `GET` | `/api/content` | List Content |
| `POST` | `/api/content` | Create Content |
| `POST` | `/api/content/{asset_id}/advance` | Advance Content |
| `GET` | `/api/finance` | Finance |
| `PUT` | `/api/finance/budget` | Set Budget |
| `POST` | `/api/finance/budget/resume` | Resume Budget |
| `GET` | `/api/memory` | Memory Index |
| `POST` | `/api/memory` | Memory Write |
| `GET` | `/api/memory/search` | Memory Search |
| `DELETE` | `/api/memory/{doc_id}` | Memory Delete |
| `GET` | `/api/memory/{doc_id}` | Memory Doc |
| `GET` | `/api/metrics` | Metrics Overview |
| `POST` | `/api/metrics` | Put Metric |
| `GET` | `/api/metrics/{metric_key}` | Metric Detail |
| `GET` | `/api/operations` | Operations |
| `GET` | `/api/products` | List Products |
| `POST` | `/api/products` | Upsert Product |

### intelligence

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/competitors` | List Competitors |
| `POST` | `/api/competitors` | Add Competitor |
| `POST` | `/api/competitors/score` | Recompute |
| `GET` | `/api/competitors/scorecard` | Scorecard |
| `PATCH` | `/api/competitors/{competitor_id}` | Rename Competitor |
| `GET` | `/api/competitors/{competitor_id}/observations` | List Observations |
| `POST` | `/api/competitors/{competitor_id}/observations` | Add Observation |
| `GET` | `/api/improvement` | Improvement |
| `GET` | `/api/improvement/metric/{metric_key}` | Metric Detail |
| `POST` | `/api/improvement/verify` | Verify |
| `GET` | `/api/weaknesses` | List Weaknesses |
| `POST` | `/api/weaknesses/{weakness_id}/approve` | Approve Weakness |
| `POST` | `/api/weaknesses/{weakness_id}/reject` | Reject Weakness |

### me — your own workspace

Thirty-one endpoints under `/api/me`, every one scoped to the signed-in user
rather than to a business. The ten personal agents install themselves on first
use. Highlights:

| | |
|---|---|
| `GET /me/brief` | The morning brief: plan, top three, what needs you, study, money, business, and the narration |
| `GET /me/review` · `GET /me/week` | Today measured against its plan · the week ahead with its load |
| `GET /me/plan` · `POST /me/plan/rebuild` | Today's plan · build it again from the current tasks |
| `GET|POST /me/tasks`, `PATCH|DELETE /me/tasks/{id}`, `GET /me/tasks/triage` | Your list, and what needs sorting |
| `GET|POST /me/goals`, `DELETE /me/goals/{id}` | Goals, and which have nothing open on them |
| `GET /me/study`, subjects, topics, `POST /me/study/topics/{id}/review` | Spaced revision: the next date is computed from your answer, never chosen |
| `GET /me/money`, expenses, commitments, `POST /me/money/commitments/{id}/paid` | What you spent, what is due, what you confirmed paying |
| `GET /me/business` | The company read one way: flags with evidence, the competitive gap, approvals waiting |
| `GET /me/team`, `PATCH /me/team/{slug}`, `POST /me/team/{slug}/run`, `GET /me/runs` | The ten assistants and every run with its cost |
| `GET|PUT /me/profile` · `POST /me/setup` | Your hours, zone, rest days and budget · install the team, optionally with labelled examples |

Every read above takes `?lang=en|ar`, and `POST /me/team/{slug}/run` takes
`"locale"` in its body; omitted, the language on your profile is used. The
Arabic is composed from the same computed numbers as the English — there is no
translation step and no language model in the path. The one exception is
`GET /me/business`, whose flag statements are the company engine's own words
and are returned verbatim with their evidence; only that endpoint's `note`
changes language, and in Arabic it says so.

A personal agent asked for a forbidden tool (`money.transfer`, `email.send`,
`message.send`, `business.write`, `secrets.read`, `system.exec`,
`agents.edit_permissions`) is refused before anything else happens.

### operations

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/activity` | Activity |
| `GET` | `/api/activity/stream` | Server-sent events. One connection per dashboard. |
| `GET` | `/api/audit` | Audit Log |
| `GET` | `/api/integrations` | Integrations |
| `GET` | `/api/reports` | List Reports |
| `POST` | `/api/reports/generate` | Generate Report |
| `GET` | `/api/reports/{report_id}` | Get Report |
| `POST` | `/api/system/emergency-stop` | Engage or release the emergency stop for this process. |
| `GET` | `/api/system/pricing` | Pricing |
| `POST` | `/api/system/resync` | Re-sync agents, workflows and integrations from the code catalogue. |
| `POST` | `/api/system/scheduler` | Scheduler |
| `GET` | `/api/system/security-scan` | Security Scan |
| `GET` | `/api/system/status` | System Status |
| `GET` | `/api/workflows` | List Workflows |
| `GET` | `/api/workflows/runs/{run_id}` | Workflow Run |
| `PATCH` | `/api/workflows/{key}` | Patch Workflow |
| `POST` | `/api/workflows/{key}/run` | Run Wf |

### organisation

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/agents` | List Agents |
| `GET` | `/api/agents/{slug}` | Get Agent |
| `PATCH` | `/api/agents/{slug}` | Patch Agent |
| `GET` | `/api/business` | Get Business |
| `PATCH` | `/api/business` | Patch Business |
| `GET` | `/api/catalogue/agents` | The source-of-truth definition, independent of any business. |
| `GET` | `/api/org` | Everything the interactive organisation map needs in one call. |

### system

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/health` | Health |

### work

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/approvals` | List Approvals |
| `POST` | `/api/approvals/expire` | Expire Stale |
| `POST` | `/api/approvals/{approval_id}/approve` | Approve |
| `POST` | `/api/approvals/{approval_id}/reject` | Reject |
| `GET` | `/api/brain/assessment` | Assessment |
| `GET` | `/api/brain/conflicts` | Brain Conflicts |
| `POST` | `/api/brain/cycle` | Assess, plan and dispatch — without running the agents. |
| `POST` | `/api/brain/review` | Brain Review |
| `GET` | `/api/objectives` | List Objectives |
| `POST` | `/api/objectives` | Create Objective |
| `DELETE` | `/api/objectives/{objective_id}` | Archive Objective |
| `GET` | `/api/tasks` | List Tasks |
| `POST` | `/api/tasks` | Create Task |
| `GET` | `/api/tasks/{task_id}` | Get Task |
| `PATCH` | `/api/tasks/{task_id}` | Patch Task |
| `GET` | `/api/tasks/{task_id}/estimate` | Estimate |
| `POST` | `/api/tasks/{task_id}/run` | Run Task Now |

## Notes on particular calls

- `POST /api/brain/cycle` runs one full assessment → proposal → assignment
  pass and returns what it decided and why. It is the single entry point for
  "think about the business now".
- `POST /api/tasks/{id}/run` executes one agent against one task. It returns
  the agent's envelope, its cost, and the tools it actually called.
- `GET /api/tasks/{id}/estimate` prices a task **before** running it.
- `POST /api/content/{id}/advance` will refuse with `402` at the `generation`
  and `publishing` stages until a matching approval exists. There is no flag
  that bypasses this.
- `PUT /api/finance/budget` sets the daily and monthly limits; when a limit is
  reached, paid work stops. `POST /api/finance/budget/resume` is the explicit
  owner decision to continue.
- `POST /api/system/emergency-stop?engage=true` refuses every tool call
  system-wide until it is disengaged.
- `GET /api/system/security-scan` runs the real configuration and permission
  checks described in [SECURITY.md](SECURITY.md) — it is not a checklist a
  model narrates.
