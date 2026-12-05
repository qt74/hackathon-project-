# Cost

Two things cost money here: tokens, when a text provider is configured, and
generation credits, when media is produced. Everything else — the analysis,
the scoring, the scheduling, the dashboard — is deterministic Python and costs
nothing per run.

## The honesty rule about rates

The built-in rates in `backend/app/llm/pricing.py` are **unverified
order-of-magnitude placeholders**, and the system says so everywhere they are
used. Any ledger row priced from an unverified rate is written with
`estimated = true`, and the UI shows an "Estimate" badge beside it. Nothing in
this product quotes a provider's price as fact.

To make costs real, set your own rates from the provider's current billing
page:

```bash
export AIOS_PRICING_JSON='{
  "anthropic:default": {"input_usd_per_mtok": 3.0, "output_usd_per_mtok": 15.0},
  "image:default":     {"input_usd_per_mtok": 0,   "output_usd_per_mtok": 0.04}
}'
```

Rates supplied this way are treated as verified and the estimate badge
disappears. Rates are in USD per million tokens; the ledger converts with
`USD_TO_QAR` (3.64, the peg).

Check what is loaded at any time: `GET /api/system/pricing`.

## What a run actually costs

| Activity | Model calls | Typical cost |
|---|---|---|
| Offline engine, any workload | 0 | **QAR 0.00** — no call is made |
| One agent task, text provider | 1 | a few fils to a few QAR, by prompt size |
| Brain cycle (assess → propose → assign) | 1 per narration step | low single-digit QAR |
| Daily health check workflow | capped at `cost_cap_qar` = 5 QAR | stops at the cap |
| Competitor intelligence (weekly) | capped at 8 QAR | stops at the cap |
| Improvement loop (weekly) | capped at 8 QAR | stops at the cap |
| Monthly review | capped at 12 QAR | stops at the cap |
| Content factory (manual) | capped at 15 QAR | stops at the cap |
| One generated image | 1 credit | priced from your media rate |
| One generated video / reel | 1 credit | priced from your media rate |

Every workflow carries its own cap and its own runs-per-day limit. Both are
enforced before the work starts, not after the bill arrives.

## The limits that actually stop spending

- `DAILY_SPEND_LIMIT_QAR` (50 by default) and `MONTHLY_SPEND_LIMIT_QAR` (750).
- `HARD_STOP_ON_BUDGET=true` — when the limit is reached, paid workflows are
  refused rather than warned about. Resuming is an explicit owner decision
  (`POST /api/finance/budget/resume`).
- Per-workflow `cost_cap_qar`, checked between graph nodes.
- `MAX_AGENT_RUNS_PER_TASK` (3) — a failing task cannot retry forever.
- `POST /api/system/emergency-stop?engage=true` — every tool call is refused,
  immediately, system-wide.

## Estimating before you spend

`GET /api/tasks/{id}/estimate` prices a task before it runs, and the content
factory shows what each pipeline step would cost before you approve it. An
approval request for paid work always states the estimated cost and whether
the rate behind it is verified.

## Running costs other than AI

Not measured by this system and listed here only so the picture is complete:
PostgreSQL hosting, one application host for the API and one for the
dashboard, and whatever your publishing, analytics and commerce providers
charge. The system reports **its own** AI cost as the `ai_operating_cost`
metric, computed from the spend ledger — that figure is real, not an estimate.
