# The personal workspace

A second workspace, beside the company one and sharing its login and database:
ten assistants that work on **your** day — your tasks, your plan, your
revision, your money, your errands — and read the business only to tell you
what needs you.

Open it at `/me`. The sidebar has a switch at the top: **Me** and **Company**.
Which one you are in is decided by the URL, so any link lands you in the right
place with the right navigation.

## What it is for

> "He finishes my daily tasks and helps me study and manage my business and
> helps me planning."

So: four areas, one workspace.

| Area | What it does |
|---|---|
| **Day and plan** | Builds today out of your real hours, around your fixed commitments, and says what will not fit. |
| **Study** | Spaced revision computed from how well you actually recalled each topic, counted down to each exam. |
| **Business** | Reads Elegant Baby's own health check and competitive position and puts the evidenced flags on your list. |
| **Money and admin** | This month's spending against your budget, the bills due, the paperwork, the repeating things. |

## The ten assistants

| | Who | What it does |
|---|---|---|
| 1 | **Chief of Staff** | Assembles the morning brief; picks today's top three and says why those three. |
| 2 | **Day Planner** | Fits the work into your real hours: demanding work in your deep-work window, light work after it. |
| 3 | **Task Keeper** | Triages the inbox; flags what is overdue, stale, oversized or blocked. |
| 4 | **Week Planner** | Lays out the week, checks each goal against what you actually did, names the ones drifting. |
| 5 | **Study Coach** | Runs the revision schedule, tracks minutes against your target, counts down to the exam. |
| 6 | **Tutor** | Explains a topic from your own notes and quizzes you; records the result as a review. |
| 7 | **Business Manager** | Reads the company side and turns each evidenced flag into a task — with the evidence attached. |
| 8 | **Money Keeper** | Spending by category against your budget, bills due, a projection labelled as an estimate. |
| 9 | **Admin Assistant** | Drafts the message, letter or checklist. Drafts only — it cannot send anything. |
| 10 | **Routine Keeper** | Rolls recurring tasks forward, keeps streaks honestly, notices a routine you quietly stopped. |

None of them run in the background. Each runs when you press Run, or as part of
the morning brief.

## What they are not allowed to do

Seven tools are refused to every personal agent **before** the tool catalogue is
consulted, so a refusal can never be disguised as an unknown tool:

`business.write` · `money.transfer` · `email.send` · `message.send` ·
`agents.edit_permissions` · `secrets.read` · `system.exec`

They cannot spend money, send a message, publish anything, change the business,
read secrets or alter their own permissions. There is a test for each.

## How the honest parts work

**The plan does not over-promise.** A task estimated at three hours that gets a
fifty-minute block is marked *started only · 130 min left*, and those minutes
are counted in `unfinished_minutes` and folded into `overflow_minutes`. The day
says "6h 10m will not be finished today" rather than reporting a full day as
complete. Nothing is silently dropped: anything with no slot at all is listed
with the reason.

**Revision dates are computed, not chosen.** An SM-2 style rule over your own
answers: the interval grows when you recall a topic and resets to one day when
you do not, and a lapse only ever lowers the ease factor, with a floor. Nothing
about a topic's schedule is invented.

**Money is what you entered.** Totals are sums of your own rows — no bank is
read. The projection is labelled `estimate` and states its method ("X QAR a day
so far this month, over N days"). With no budget set, the budget reads
*unavailable* rather than a guess. Only a commitment you marked as paid
automatically is recorded for you; everything else waits for you to confirm,
because the system cannot know whether you actually paid it.

**The business bridge runs one way.** It reads the company system — the health
check, the competitive score, the approvals waiting — and can put a task in
your **inbox**. It never writes to the business. A flag with no evidence behind
it is not raised at all, the same flag is not raised twice within fourteen days,
and at most five arrive at a time.

**The inbox is not your plan.** Anything an agent proposes lands in `inbox` and
stays out of the day until you accept it. A task you wrote yourself starts as
`todo` — you wrote it down, so it is yours.

**The narration is the only part a model touches.** Every number is computed in
Python first; the model is given those numbers and asked only to write them up.
With no provider key the offline engine composes the same text from the same
numbers and says so: *"Written by the offline engine from your own rows — no
language model was called, and nothing above was generated."*

## Your data is yours

Personal tables are keyed to `users.id`, not to `businesses.id`. An admin of the
same business signing in to the company side cannot read your tasks, your
revision, your spending or your plans.

## The pages

| Page | |
|---|---|
| `/me` | Today — the brief, the day's blocks, what will not be finished, the top three, what needs you |
| `/me/tasks` | Everything you are carrying, the inbox, and what needs sorting |
| `/me/plan` | The week, how full it is, and your goals |
| `/me/study` | Subjects, topics, what is due, and the review buttons |
| `/me/money` | This month, where it went, bills to deal with, commitments |
| `/me/business` | What Elegant Baby needs from you, with the evidence |
| `/me/team` | The ten assistants, what each can do, and every run with its cost |
| `/me/settings` | Your hours, deep-work window, rest days, budget, language |

## Setting it up

The ten assistants install themselves the first time you open any `/me` page.
To add a few clearly labelled starting rows, use **Add example rows** in
Settings — every one is titled "Example …", it is skipped if you already have
tasks, and they are yours to delete.

## API

Thirty-one endpoints under `/api/me`, all scoped to the signed-in user. See
[API.md](API.md).

## What needs a credential

Only the wording. Without a provider key every assistant still runs, every
number is still computed, and the text is composed offline and labelled as
such. A key changes:

- the **narration** on all of them — phrasing only, never the figures;
- the **Tutor's** explanations and questions, which are the one thing that
  cannot be computed offline: without a key it says so instead of inventing an
  explanation;
- the **Admin Assistant's** drafts, for the same reason.
