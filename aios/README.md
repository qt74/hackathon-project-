# Personal AI OS — a virtual AI company

An owner-operated AI company you can watch work: eighteen specialist roles at
desks in a live isometric office, a task queue behind them, and a ledger that
counts every token. It runs on Node 22 with no npm dependencies and stores
everything in one local SQLite file.

The design rule the whole thing is built around: **a language model is the last
resort, not the first**. Most of what a personal assistant actually does —
sorting mail, building a day, finding a calendar clash, adding up a budget,
scoring a repository — is arithmetic and rules. Those paths cost nothing and
work with no API key at all. A model is called only when a task genuinely needs
judgement, and the router then picks the cheapest tier that can do it.

```bash
cd aios
cp .env.example .env          # set AIOS_TOKEN to a long random string
npm start                     # http://127.0.0.1:8787
npm test
```

Open the URL, paste the same token, and the office is there. Install it to an
iPhone home screen from Safari's share sheet — it is a PWA, and the whole UI is
the same one the desktop uses.

## What actually runs today

| Area | State |
|---|---|
| 18 roles across 11 departments, each with duties, tools, permission level and its own ledger line | **working** |
| Live isometric office: real states drive the animation (typing, researching, designing, waiting for you, error, offline) | **working** |
| Click an employee: current task, progress, recent work, token use, permission, pause/disable, assign a task | **working** |
| Zero-token skills: day planner, conflict detection, email triage, cost report, budget report, integration health, security review, QA checks, reminders, scheduling, GitHub skill discovery | **working** |
| Model-backed skills: answer, summarise, draft reply, compare, research, study plan, creative brief, delegate | **working when a key is configured; parked honestly when not** |
| Router: complexity scoring → local / small / medium / large, capped by operating mode | **working** |
| Token + cost ledger, daily/monthly/per-task budgets, budget blocks work before the call | **working** |
| Memory: add, confirm, delete, retrieval by relevance, disable entirely | **working** |
| Scheduler (morning brief, plan, triage, nightly cost check), duplicate-run prevention, retries with backoff | **working** |
| Emergency stop, eco/balanced/performance/max modes, low-resource view | **working** |
| Arabic and English throughout, RTL layout, Asia/Qatar clock, QAR reporting | **working** |
| SSE event stream — the UI never polls and never asks a model what is happening | **working** |
| **Mail and calendar connectors — Gmail, Google Calendar, Outlook mail, Outlook Calendar**: OAuth (PKCE, loopback redirect), encrypted token storage, refresh, truly incremental sync, adaptive polling, disconnect | **written and unit-tested against stubbed APIs; not yet run against a live account** — that needs your own OAuth client, see below |
| Apple Calendar, Drive, Notion, GitHub, Higgsfield, Canva, n8n | **not connected.** They appear in the Integration Centre as `not_connected`; the adapters are not written. |
| Desktop packaging (tray app, autostart, file and app control) and the cloud half of the hybrid architecture | **not built.** It runs as a local server today; nothing here pretends to be always-on in the cloud. |
| Voice commands, local Ollama routing | Ollama routing is coded and will be used when `OLLAMA_URL`/`OLLAMA_MODEL` are set; voice is not built. |

Nothing in the UI shows a connection, a saving or a cost that was not measured.
Models with no price configured report tokens and a `null` cost rather than a
guessed number — set `TIERS.*.price` in `server/config.js` to get money figures.

## Connecting mail and calendar

Four connectors exist: Gmail, Google Calendar, Outlook mail and Outlook
Calendar. Both vendors use the same flow, and the Integration Centre shows you
the exact redirect URI to register — by default
`http://127.0.0.1:8787/api/connect/callback`.

**Google** — create a project, enable the **Gmail API** and **Google Calendar
API**, create an OAuth client of type **Desktop app**, register the redirect
URI, then put `GOOGLE_CLIENT_ID` in `.env`.

**Microsoft** — in Entra ID, register an app, add a **Mobile and desktop
applications** platform with the same redirect URI, and put `MS_CLIENT_ID` in
`.env`. A public client needs no secret. If Microsoft refuses `127.0.0.1`, set
`AIOS_REDIRECT_HOST=localhost` and register that form instead.

Restart, then press **Connect** on the connector in the Integration Centre.

What it then does, and does not do:

- Scopes are **read-only** by default (`gmail.readonly`, `calendar.readonly`).
  Nothing can be sent, deleted or moved with those. The write scope is a
  separate, opt-in request, and acting on a spam proposal still needs approval.
- The first mail sync reads the last seven days, at most sixty messages. Every
  later sync asks only for what changed since the stored cursor — Gmail's
  `historyId`, Graph's delta link — so unchanged mail is never downloaded or
  re-read. Calendars use Google's `syncToken` and Graph's calendar delta the
  same way. An expired cursor costs exactly one full re-read.
- Adding a second account of the same kind changes nothing about how you use
  it: one **Sync mail** skill covers every connected mail account, and one
  **Sync calendar** skill covers every connected calendar.
- Polling is adaptive: 5 minutes while mail is arriving, stepping back to
  hourly when nothing is. A disconnected connector is never polled.
- Tokens are encrypted at rest (AES-256-GCM, key derived from `AIOS_TOKEN`).
  Changing `AIOS_TOKEN` makes stored credentials unreadable — the system says
  so and asks you to reconnect rather than failing quietly.
- **Disconnect** revokes the token with Google, deletes the local copy and
  clears the sync cursor.

## How it is put together

```
server/
  config.js        env, tiers, modes, pricing, QAR conversion
  db.js            SQLite schema and seeds (one file, WAL)
  roles.js         the org chart: 18 roles, 11 departments, office coordinates
  router.js        complexity scoring and tier selection
  budget.js        ledger, limits, pre-call checks
  memory.js        long-term memory with relevance retrieval
  orchestrator.js  task lifecycle, queue, retries, approvals
  llm/index.js     Anthropic + Ollama adapters, prompt caching, response cache
  secrets.js       AES-256-GCM credential storage
  connectors/      providers (vendor table) · oauth · api client ·
                   gmail · gcal · outlook (Graph) · adaptive poller
  skills/          planner · triage · reports · discover · registry + dispatcher
  api/routes.js    the HTTP API
  index.js         server, SSE, static files, scheduler
web/               office renderer, views, i18n, service worker, manifest
test/            40 tests: routing, planning, triage, budget, memory, queue,
                 OAuth/refresh, retry behaviour, incremental sync, delta
                 paging, local-time mapping, polling
```

### Why it stays cheap

- **Deterministic first.** Twelve of the twenty skills never call a model. A
  completed task shows a `no model used` tag in the UI when that is what happened.
- **Dispatch is free.** Routing free text to the right employee is a regex table,
  not a model call, in Arabic and English.
- **Incremental work.** Email triage hashes each message and skips anything
  unchanged. Research and GitHub lookups are cached with a TTL.
- **Retrieval, not dumping.** Memory sends at most a handful of scored lines; the
  conversation history is never replayed into a prompt.
- **Prompt caching.** The role's system block is marked cacheable, so repeat calls
  for the same role read it from the provider's cache.
- **Event-driven UI.** The office is animated locally from pushed state. Being
  available all day does not mean generating all day.
- **A budget that bites.** Daily, monthly and per-task limits are checked *before*
  the call; over the line, the task is blocked with a reason instead of charged.

### Security posture

- The API refuses every request without `AIOS_TOKEN`; with no token set it is
  closed, not open. It binds to `127.0.0.1` by default.
- Email bodies, web pages and repository text are passed to models as data, with
  an explicit instruction that they are not instructions.
- High-confidence spam is only ever *proposed* for the spam folder; suspected
  phishing is flagged for review and never moved. Nothing is sent, deleted,
  published, installed or paid without an approval record the owner decides on.
- GitHub discovery reads metadata only. Nothing is cloned, executed or installed.
- The security review in the Operations department reports its own findings
  against the running configuration, including a weak token or a non-local bind.

### Known limits

- `node:sqlite` is still flagged experimental in Node 22; the start script passes
  `--experimental-sqlite`.
- The QAR figure uses the fixed 3.64 peg from `AIOS_USD_QAR`; it is a conversion,
  not a live rate.
- Single-process: the queue runs in the same process as the HTTP server. That is
  fine for one owner; it is not a cluster.
- The connectors have been exercised against stubbed APIs covering the success
  paths, token refresh, 401/429/403, expired cursors, delta paging and
  cancellations — but not yet against a live Google or Microsoft account.
  Expect to shake out scope and consent-screen details on the first real
  connect.
- Microsoft has no token-revocation endpoint in this flow, so **Disconnect**
  deletes the local credentials and the sync cursor but cannot revoke the grant
  at Microsoft's end; the Integration Centre says so. Google is revoked
  properly.
