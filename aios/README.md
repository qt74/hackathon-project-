# AI Company Operating System

An autonomous AI company for **Elegant Baby** — premium baby and children's
retail, Qatar, QAR, Arabic and English — built so that it can run any other
business by changing data rather than code.

Not a dashboard, not a chatbot: a brain that reads the business, decides what
is worth doing, assigns it to one of 53 agents, and then checks whether doing
it actually improved anything.

## It runs with no API key

Analysis here is deterministic Python; a language model, when one is
configured, only writes the prose around the numbers. So with no credentials
at all you still get real inventory cover, real margins, real competitive
scores and a real improvement loop — and anything that would have been
model-written is marked `simulated` with confidence `0.0` rather than
invented. Cost in that mode is exactly zero.

## Quick start

```bash
cd aios/backend
python3 -m venv .venv && ./.venv/bin/pip install -r requirements.txt
export DATABASE_URL=postgresql+psycopg://aios:aios@127.0.0.1:5432/aios
./.venv/bin/python scripts/manage.py init --owner-email you@example.com --owner-password "a-long-password"
./.venv/bin/python scripts/manage.py seed       # optional demo data
./.venv/bin/python -m uvicorn app.main:app --port 8000

cd ../frontend && npm install && npm run dev    # http://localhost:3000
```

Full instructions, Docker and the production checklist:
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## What is in here

| | |
|---|---|
| **The brain** | Observe → Analyse → Identify weakness → Research → Recommend → Prioritise → Approve → Execute → Measure → Learn. Judged on verified improvements, not reports written. |
| **53 agents** | CEO 1 · Marketing 12 · Revenue 10 · Operations 10 · Finance 8 · Strategy 7 · Technology 5. Each with its own prompt, tools, KPIs, memory scope, retries, escalation and cost record. Executed on demand, never 53 idle processes. |
| **Competitive intelligence** | 13 weighted dimensions summing to 100, evidence-gated, with coverage and exclusions reported beside every total. Weaknesses carry all ten required fields. |
| **Content factory** | Research → Strategy → Script → Storyboard → Generation → Quality → Brand → **Owner approval** → Publishing → Performance. Stops dead at generation and publishing. |
| **Business memory** | Structured tables plus documents, hybrid lexical + vector retrieval, every result carrying its source, date, confidence and access scope. |
| **Command centre** | 18 pages, interactive org map, live activity over SSE, light and dark, English LTR and Arabic RTL. |
| **A personal workspace** | Ten assistants that work on your own day — tasks, plan, study, money, errands — beside the company, sharing the login, with your rows kept to your login and not to the business. Bilingual front and back: every `/api/me` read takes `?lang=en\|ar` and composes its Arabic from the same computed numbers rather than translating. [PERSONAL.md](docs/PERSONAL.md) |
| **Controls** | Ten approval classes, daily and monthly budgets with a hard stop, per-workflow cost caps, emergency stop, full audit log, a real security scan. |

## Honesty rules, enforced in code

- Missing credential → `501 not_configured`. Never a pretend success.
- Every number carries `data_quality`: actual · estimate · target ·
  unavailable · seed_sample. Demo data says so wherever it appears.
- Competitor scores come only from evidenced, in-date observations; the rest
  is excluded and counted openly.
- No agent may change its own permissions, touch secrets or modify production
  code — checked before the tool catalogue is consulted, so the refusal
  cannot be disguised as an unknown tool.
- Nothing paid runs without an approval that names it.

Each of these has a test behind it.

## Layout

```
aios/
├── backend/            FastAPI, SQLAlchemy, PostgreSQL
│   ├── app/
│   │   ├── agents/     53 definitions, 53 prompts, the output contract
│   │   ├── orchestrator/  the CEO brain
│   │   ├── graph/      the workflow engine and 5 built-in workflows
│   │   ├── tools/      the only way an agent can act
│   │   ├── memory/     chunking, embeddings, hybrid retrieval
│   │   ├── llm/        provider abstraction + the offline engine
│   │   ├── personal/   your own workspace: planner, study, money, tasks
│   │   └── routers/    the API
│   ├── migrations/     001_init.sql, generated from the models
│   ├── scripts/        manage.py — init, seed, run, report, scan, status
│   └── tests/          208 tests
├── frontend/           Next.js 16, Tailwind, React Flow, EN/AR
│                       /command… the company · /me… your own workspace
└── docs/
```

## Documentation

| | |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it is put together and why |
| [AGENTS.md](docs/AGENTS.md) | All 53, their tools and KPIs |
| [API.md](docs/API.md) | Every endpoint, the refusal codes, the live stream |
| [SECURITY.md](docs/SECURITY.md) | What is enforced, where, and which test proves it |
| [INTEGRATIONS.md](docs/INTEGRATIONS.md) | What needs a credential and what happens without one |
| [COSTS.md](docs/COSTS.md) | What a run costs and how spending is capped |
| [PERSONAL.md](docs/PERSONAL.md) | The personal workspace: the ten assistants and what they may not do |
| [OWNER-GUIDE.md](docs/OWNER-GUIDE.md) | For the business owner |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Install, test, Docker, production checklist |

## State of this build

Working end to end, offline: the brain cycle, all 53 agents, competitive
scoring, inventory and margin analysis, memory and retrieval, budgets,
approvals, the audit log, the activity stream, the security scan, the five
workflows and all 18 dashboard pages — plus the personal workspace: the ten
assistants, the day planner with honest overflow, spaced revision, spending
and bills, and its eight pages. 208 backend tests pass; both workspaces were
driven in a real browser across light and dark, English and Arabic, with no
console errors.

Needs your credentials: model-written narration, generated images and video,
publishing to Meta, ad management, Canva rendering, Shopify, GA4, email and
WhatsApp. None of these were called in this build, no deployment was
performed, and nothing is reported as live that was not actually run.
