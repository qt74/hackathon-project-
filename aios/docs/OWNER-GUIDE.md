# Owner guide

Written for the person who owns the business, not the person who owns the
server.

## What this is

A company of 53 AI agents organised under one brain, which looks at your
numbers, decides what is worth doing, assigns it, and then checks whether
doing it actually improved anything. It cannot spend your money, publish
anything, change a price or email a customer without you saying yes.

## Your first fifteen minutes

1. Sign in with the owner account.
2. **Command centre** — press **Run a brain cycle**. In a few seconds you get
   a list of flags with the evidence behind each one and the agent that owns
   it.
3. **Competitor intelligence** — the seeded competitors are placeholders
   named "Competitor A (rename me)". Rename them and record real
   observations. Each one needs evidence: a URL or a note. Without evidence
   the scorer ignores it, by design.
4. **Business performance** — every tile carries a label: Actual, Estimate,
   Target, Demo data or Unavailable. Demo data means exactly that; replace it
   with your own.
5. **System settings** — set your daily and monthly AI budget.

## The labels, and why they matter

| Label | Meaning |
|---|---|
| **Actual** | Measured from your own data. |
| **Estimate** | Derived, with a stated assumption behind it. |
| **Target** | What you said you wanted, not what is happening. |
| **Demo data** | Seeded sample. Not your business. Replace it. |
| **Unavailable** | No source connected. Not zero, not assumed — unknown. |

If a number has no label, that is a bug. Report it.

## Running the company

**Agent management** — all 53, what each has cost, when it last ran, and
Pause / Resume / Disable on every row. A disabled agent is not assigned work.

**Organisation map** — the brain at the centre, the seven departments around
it. Click a department to open its agents; click an agent for its prompt,
tools, KPIs and task history. A line only animates while that part of the
company is actually working.

**Workflows** — five of them, all off until you turn them on:

| Workflow | Cadence | Cost cap |
|---|---|---|
| Daily health check | daily | 5 QAR |
| Competitor intelligence | weekly | 8 QAR |
| Improvement loop | weekly | 8 QAR |
| Content factory | manual | 15 QAR |
| Monthly review | monthly | 12 QAR |

Nothing runs on a schedule until both the global scheduler and the individual
workflow are switched on. You can always run one once with **Run now**.

**Approvals** — every request states what it will do, what it will cost and
whether it can be undone. These ten classes always need you:

spending money · subscriptions · generation credits · publishing · advertising
· price changes · customer communications · production changes · deleting data
· sharing sensitive information

An approval is decided once. Rejecting is a normal outcome, and the system
records why.

**Content factory** — Research → Strategy → Script → Storyboard → Generation →
Quality → Brand → **Your approval** → Publishing → Performance. It stops dead
at generation and at publishing. Drafting is free; generation is not.

**Business improvement** — the loop, and the honest scoreboard for it:
weaknesses on the books, experiments run, improvements *verified*, and
attempts that failed. Failures are kept so the same idea is not retried
blindly.

## Money

**Finance** shows spend today, this month, by agent and by provider, against
your limits. When a limit is reached, paid work stops — it does not keep
running with a warning. Resuming is a decision you make.

Rates marked **Estimate** have not been checked against a provider's price
list. Until you set your own rates, treat AI cost figures as the right order
of magnitude, not an invoice.

**If something is wrong, engage the emergency stop** in System settings. Every
tool call is refused immediately, everywhere, until you disengage it.

## What needs a credential

Out of the box, with no keys at all, everything in this list works: the
agents, the brain, competitive scoring, inventory and margin analysis, memory,
budgets, approvals, the audit log and the whole dashboard. What you lose is
model-written prose, which is marked as simulated rather than invented.

To get real sales, sessions, publishing or generated media you need the
matching integration — see [INTEGRATIONS.md](INTEGRATIONS.md). Until then the
system says "not configured" rather than making something up.

## Reading the activity feed

The right-hand rail is the live record: which agent started, what it finished,
what was halted and why, what is waiting on you. Everything in it is stored,
so **Activity and audit** shows the same history tomorrow. `workflow.halted`
with a message about a paid gate is the system protecting your money, not a
failure.

## Arabic

The language switch in the header flips the whole interface to Arabic with
right-to-left layout, including the org map, numbers and dates. Agents have
Arabic names and content assets carry a language.

## Your own workspace

The sidebar has a switch at the top: **Company** and **Me**. "Me" is yours —
ten assistants that work on your day rather than the business: today's plan
built from your real hours, your tasks and routines, your revision schedule,
your spending and bills, and the handful of things the business needs from you.

Three things to know before you lean on it:

- **It will tell you what will not fit.** If your open work needs more hours
  than the day holds, it says so in minutes rather than quietly slicing the
  work. A long task that gets one block is marked *started only*, with the
  remainder counted.
- **The business side can only hand you a task.** The Business Manager reads
  Elegant Baby and puts evidenced flags in your **inbox**. It never changes
  anything in the business, and nothing it suggests enters your day until you
  accept it.
- **Your rows are yours.** They are stored against your login, not the
  business, so another admin on the company side cannot read them.

Set your hours in **How my day works** first — day start and end, your
best-thinking window, rest days and, if you want the budget to mean anything,
a monthly figure. Everything else is computed from those.

The full account is in [PERSONAL.md](PERSONAL.md).

## Two rules worth keeping

1. **Replace the demo data.** Decisions made on seeded samples are decisions
   made on fiction, and the system labels it as such for exactly that reason.
2. **Evidence or it does not count.** A competitor observation without a
   source is ignored by the scorer. That is the feature, not an obstacle.
