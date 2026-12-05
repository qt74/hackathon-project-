# Architecture

## The shape of it

```
                 ┌──────────────────────────────────────────┐
  Owner  ─────►  │  Next.js dashboard (18 pages, EN/AR)      │
                 │  React Flow org map · SSE activity feed    │
                 └───────────────┬──────────────────────────┘
                                 │  REST + Server-Sent Events
                 ┌───────────────▼──────────────────────────┐
                 │  FastAPI                                  │
                 │  ├─ routers/   auth, org, work, data,     │
                 │  │              intel, ops                │
                 │  ├─ orchestrator/  the CEO brain          │
                 │  ├─ graph/     stateful workflow engine   │
                 │  ├─ agents/    53 definitions + prompts   │
                 │  ├─ tools/     the only way to act        │
                 │  ├─ memory/    hybrid retrieval           │
                 │  ├─ llm/       provider abstraction       │
                 │  └─ budget, security, events              │
                 └───────────────┬──────────────────────────┘
                                 │
              ┌──────────────────┴────────────────────┐
              │  PostgreSQL 16 (+ pgvector if present) │
              │  28 tables · audit log · spend ledger  │
              └────────────────────────────────────────┘
```

## The one design decision everything follows from

**Analysis is deterministic Python; the language model only narrates.**

Inventory cover, margin, reorder quantities, metric deltas, competitive
scores, improvement verification — all of it is computed from rows in the
database by ordinary code. A model, when one is configured, writes the
sentences around those numbers.

Three things fall out of that:

1. The system produces real answers with **no API key at all**. The offline
   engine computes everything and marks the narration `simulated: true`,
   confidence `0.0`.
2. Numbers cannot be hallucinated, because no model produced them.
3. Cost is bounded and small. Tokens are spent on prose, not arithmetic.

## The brain

`backend/app/orchestrator/brain.py` runs one cycle:

**Observe → Analyse → Identify weakness → Research → Recommend → Prioritise →
Approve → Execute → Measure → Learn**

- *Assess* reads business health, competitive position, the improvement
  funnel, budget position and every active objective; it also refreshes the
  two metrics the system measures about itself (`ai_operating_cost` from the
  spend ledger, `competitive_score` from the scoring engine).
- *Propose* turns each evidenced flag into a task with a stated expected
  outcome. A flag with no evidence does not become a task.
- *Assign* routes each task to the agent whose role owns that KPI, respecting
  `MAX_OPEN_TASKS_PER_AGENT` so one agent is not flooded.
- *Review* checks completed work against the outcome it promised, and marks it
  verified, inconclusive or failed. Failures stay on the record so the same
  idea is not retried blindly.

The loop is judged on verified improvements, not on reports written.

## Agents

53 definitions in `backend/app/agents/catalog.py`, one prompt file each in
`backend/app/agents/prompts/`, prefixed with a shared constitution. An agent
is **data plus a prompt, executed on demand** — never a long-lived process.
Running 53 idle processes would cost money to accomplish nothing.

Every run returns the same JSON envelope (`agents/contract.py`). A malformed
envelope is repaired once and then rejected loudly. Each run records its
tokens, cost, tools called, duration and outcome.

See [AGENTS.md](AGENTS.md) for the full roster.

## Tools

`backend/app/tools/registry.py` is the only way an agent affects anything.
Each call is checked in this order:

1. Is the tool forbidden to all agents? → `ToolDenied`
2. Does this agent hold it? → `ToolDenied`
3. Is emergency stop engaged? → refused
4. Does it need an approval? → `ApprovalRequired` (`402`)
5. Does it need a credential we do not have? → `NotConfigured` (`501`)
6. Would it exceed the budget? → refused

Then, and only then, it runs — and the result, the cost and the audit row are
written together.

## Workflows

A small stateful graph engine (`backend/app/graph/`) — the LangGraph-shaped
piece, built here so it has no extra dependency. Nodes return a patch to the
shared state; the run persists `state` and `node_log` after every node, so a
crash leaves a readable partial run rather than orphaned work. Cost caps and
per-day run caps are checked between nodes.

Five built-in workflows: daily health check, competitor intelligence
(weekly), improvement loop (weekly), content factory (manual), monthly review.
All are **disabled by default**; the owner enables each one, and the global
scheduler switch must also be on.

## Competitive intelligence

13 weighted dimensions summing to exactly 100, each with a freshness window.
An observation with no evidence, or one past its window, is **excluded from
the total and counted openly** beside it. The total is a weighted mean over
covered weight only, reported next to its coverage, so a high score on thin
evidence cannot pass as a high score. Weaknesses carry all ten required
fields or they are marked incomplete.

## Memory

Structured tables plus a document store with chunking. Retrieval is hybrid:
lexical BM25-style scoring (0.6) blended with vector cosine (0.4). Embeddings
are 512-dimension feature hashing with Arabic normalisation when no embedding
provider is set — deterministic, free, and honest about being lexical rather
than semantic. Every chunk returns its source, timestamp, confidence and
access scope.

## Live activity

Every meaningful event is persisted to `activity_events` and streamed over
SSE. The dashboard renders from those rows, so a reconnect shows the same
history. Nothing on screen is decorative motion: an edge on the org map
animates only while that part of the organisation is actually working.

## Frontend

Next.js app router, Tailwind with colour roles as CSS custom properties, a
hand-built SVG chart kit (no chart dependency), React Flow for the org map,
and `dir`-switched EN/AR. Pages render only from API data and show explicit
`unavailable` states — there is no mock data path in the frontend at all.

## Multi-business

Everything tenant-scoped hangs off `business_id`, and the business profile
(name, market, currency, locales, brand) is a row, not a constant. Elegant
Baby is the first tenant, not a hard-coded one; the agent catalogue,
dimensions and workflows are business-agnostic.
