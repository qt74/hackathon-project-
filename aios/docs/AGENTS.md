# The 53 agents

Every agent in this system is a row of data plus a markdown prompt, not a
running process. One is executed when a task is assigned to it; when no task
is open it costs nothing and holds no resources. That is deliberate: 53
continuously running processes would burn money to do nothing.

- **Definitions:** `backend/app/agents/catalog.py` (identity, department, role,
  tools, KPIs, memory access, escalation).
- **Prompts:** `backend/app/agents/prompts/<slug>.md`, one file per agent, each
  prefixed at runtime with the shared constitution (`HOUSE_RULES` in
  `backend/app/agents/prompts.py`).
- **Output contract:** `backend/app/agents/contract.py` — every agent must
  return the same JSON envelope; a malformed envelope is repaired once, then
  the run fails loudly rather than being silently accepted.
- **Tools:** `backend/app/agents/tools_spec.py` lists what exists and
  `FORBIDDEN_FOR_AGENTS` lists what no agent may ever hold (changing its own
  permissions, editing production code, touching secrets).

Each agent carries: a unique identity, its own prompt, an explicit tool list,
input/output schemas, KPIs, memory scope, retry and escalation rules, and a
per-run cost and token record in `spend_ledger` and `agent_runs`.

## Headcount

| Department | Key | Agents |
|---|---|---|
| Executive | `ceo` | 1 |
| Marketing | `cmo` | 12 |
| Revenue & Customers | `cro` | 10 |
| Operations | `coo` | 10 |
| Finance | `cfo` | 8 |
| Strategy | `cso` | 7 |
| Technology | `cto` | 5 |
| **Total** | | **53** |

## The roster

### Executive — `ceo` (1 agents)

| Agent | Slug | What it owns | Tools | KPIs |
|---|---|---|---|---|
| Chief Executive Agent | `ceo-brain` | Central orchestrator and single point of accountability | `memory.search`, `metrics.read`, `memory.write`, `tasks.create`, `tasks.delegate`, `tasks.update`, `approvals.request`, `report.write`, `competitors.read`, `finance.read`, `campaigns.read`, `experiment.record` | objective_progress, verified_improvements, rework_rate, ai_cost_per_verified_improvement |

### Marketing — `cmo` (12 agents)

| Agent | Slug | What it owns | Tools | KPIs |
|---|---|---|---|---|
| Chief Marketing Officer | `cmo` | Owns demand generation and brand equity | `memory.search`, `metrics.read`, `campaigns.read`, `campaigns.write`, `tasks.create`, `tasks.delegate`, `approvals.request`, `memory.write` | marketing_sourced_revenue, roas, cost_per_acquisition |
| Content Manager | `content-manager` | Owns the content calendar and the production queue | `memory.search`, `metrics.read`, `products.read`, `campaigns.read`, `content.draft`, `tasks.create`, `tasks.delegate`, `memory.write` | calendar_coverage, brief_rejection_rate |
| Trend Researcher | `trend-researcher` | Finds what Qatari parents are actually responding to | `memory.search`, `metrics.read`, `web.research`, `memory.write`, `competitors.read` | trends_converted, trend_hit_rate |
| Copywriter | `copywriter` | Writes the words, natively, in both languages | `memory.search`, `metrics.read`, `products.read`, `content.draft`, `memory.write` | copy_approved_first_pass, engagement_rate |
| Image Generator | `image-generator` | Produces product and lifestyle imagery | `memory.search`, `metrics.read`, `products.read`, `content.draft`, `content.generate_image`, `approvals.request` | assets_approved, cost_per_approved_asset, brand_rejections |
| Video Generator | `video-generator` | Produces short-form video and Reels | `memory.search`, `metrics.read`, `products.read`, `content.draft`, `content.generate_video`, `approvals.request` | videos_delivered, cost_per_video, avg_watch_through |
| Graphic Designer | `graphic-designer` | Lays out banners, promotional graphics and story frames | `memory.search`, `metrics.read`, `content.draft`, `products.read`, `memory.write` | layouts_delivered, rtl_parity |
| Social Media Manager | `social-media-manager` | Owns the channels and the posting schedule | `memory.search`, `metrics.read`, `campaigns.read`, `content.publish`, `approvals.request`, `memory.write`, `tasks.create` | reach, engagement_rate, posting_adherence |
| Advertising Strategist | `ads-strategist` | Plans and sizes paid media | `memory.search`, `metrics.read`, `campaigns.read`, `campaigns.write`, `finance.read`, `ads.manage`, `approvals.request` | roas, cost_per_acquisition, wasted_spend |
| SEO Specialist | `seo-specialist` | Wins non-paid search demand in two languages | `memory.search`, `metrics.read`, `products.read`, `web.research`, `weakness.create`, `memory.write` | organic_sessions, indexed_products |
| Brand Guardian | `brand-guardian` | The last gate before anything carries the brand's name | `memory.search`, `metrics.read`, `products.read`, `memory.write`, `tasks.update` | assets_reviewed, escaped_defects |
| Campaign Manager | `campaign-manager` | Runs campaigns end to end against a number | `memory.search`, `metrics.read`, `campaigns.read`, `campaigns.write`, `tasks.create`, `tasks.delegate`, `experiment.record`, `memory.write`, `approvals.request` | campaigns_hitting_kpi, campaign_margin_contribution |

### Revenue & Customers — `cro` (10 agents)

| Agent | Slug | What it owns | Tools | KPIs |
|---|---|---|---|---|
| Chief Revenue Officer | `cro` | Owns revenue, conversion and retention | `memory.search`, `metrics.read`, `finance.read`, `campaigns.read`, `products.read`, `tasks.create`, `tasks.delegate`, `approvals.request`, `memory.write` | revenue, gross_margin, repeat_rate |
| Sales Manager | `sales-manager` | Drives day-to-day selling performance | `memory.search`, `metrics.read`, `products.read`, `campaigns.read`, `tasks.create`, `memory.write` | revenue, units_per_transaction, target_attainment |
| Customer Support Agent | `customer-support` | Answers customers correctly, in their language, fast | `memory.search`, `metrics.read`, `products.read`, `content.draft`, `email.send`, `approvals.request`, `tasks.create`, `memory.write` | first_reply_quality, csat, escalation_accuracy |
| Lead Generator | `lead-generator` | Finds new demand pools, ethically | `memory.search`, `metrics.read`, `web.research`, `campaigns.read`, `memory.write`, `tasks.create` | qualified_pools, lead_to_customer |
| Customer Retention Agent | `retention-agent` | Makes the second and third purchase happen | `memory.search`, `metrics.read`, `products.read`, `content.draft`, `campaigns.read`, `experiment.record`, `memory.write`, `tasks.create` | repeat_rate, churn_rate, clv |
| Product Recommendation Agent | `product-recommender` | Puts the right product in front of the right parent | `memory.search`, `metrics.read`, `products.read`, `memory.write` | average_order_value, attach_rate |
| Customer Feedback Analyst | `feedback-analyst` | Turns what customers say into what we change | `memory.search`, `metrics.read`, `products.read`, `weakness.create`, `memory.write`, `tasks.create` | themes_identified, themes_resolved, csat |
| Conversion Optimizer | `conversion-optimizer` | Removes friction between interest and purchase | `memory.search`, `metrics.read`, `web.research`, `experiment.record`, `weakness.create`, `memory.write` | conversion_rate, tests_run, test_win_rate |
| CRM Manager | `crm-manager` | Keeps the customer record trustworthy and lawful | `memory.search`, `metrics.read`, `memory.write`, `tasks.create`, `approvals.request` | segment_coverage, data_minimisation |
| Sales Forecasting Agent | `sales-forecaster` | Says what next month looks like, with error bars | `memory.search`, `metrics.read`, `products.read`, `finance.read`, `metrics.write`, `memory.write` | forecast_error, forecast_coverage |

### Operations — `coo` (10 agents)

| Agent | Slug | What it owns | Tools | KPIs |
|---|---|---|---|---|
| Chief Operating Officer | `coo` | Owns execution reliability and operating cost | `memory.search`, `metrics.read`, `products.read`, `finance.read`, `tasks.create`, `tasks.delegate`, `approvals.request`, `memory.write` | in_stock_rate, order_cycle_time, operating_cost_ratio |
| Inventory Manager | `inventory-manager` | Right stock, right depth, least cash tied up | `memory.search`, `metrics.read`, `products.read`, `products.write`, `finance.read`, `approvals.request`, `tasks.create`, `memory.write` | in_stock_rate, stock_turn, dead_stock_value |
| Supplier Analyst | `supplier-analyst` | Scores suppliers on what they actually delivered | `memory.search`, `metrics.read`, `products.read`, `finance.read`, `memory.write`, `weakness.create`, `tasks.create` | supplier_fill_rate, landed_cost_variance |
| Order Manager | `order-manager` | Gets every order out correctly | `memory.search`, `metrics.read`, `products.read`, `content.draft`, `tasks.create`, `memory.write` | on_time_rate, order_cycle_time, order_defect_rate |
| Quality Control Agent | `quality-control` | Guards product condition and safety compliance | `memory.search`, `metrics.read`, `products.read`, `weakness.create`, `tasks.create`, `memory.write` | return_rate, safety_documentation |
| Workflow Manager | `workflow-manager` | Owns how work actually flows through the OS | `memory.search`, `metrics.read`, `tasks.create`, `tasks.update`, `memory.write`, `approvals.request` | workflow_success_rate, workflow_cost_per_run |
| Task Manager | `task-manager` | Keeps the queue honest | `memory.search`, `metrics.read`, `tasks.create`, `tasks.update`, `tasks.delegate`, `memory.write` | queue_age, blocked_tasks |
| Performance Monitor | `performance-monitor` | Watches the agents themselves | `memory.search`, `metrics.read`, `finance.read`, `memory.write`, `tasks.create`, `approvals.request` | agent_acceptance_rate, cost_per_accepted_output |
| Store Operations Agent | `store-operations` | Translates decisions into shop-floor actions | `memory.search`, `metrics.read`, `products.read`, `content.draft`, `tasks.create`, `memory.write` | checklist_completion, display_compliance |
| Process Optimization Agent | `process-optimizer` | Makes the same work cost less | `memory.search`, `metrics.read`, `finance.read`, `experiment.record`, `weakness.create`, `memory.write`, `tasks.create` | process_cost_saved, cycle_time_reduction |

### Finance — `cfo` (8 agents)

| Agent | Slug | What it owns | Tools | KPIs |
|---|---|---|---|---|
| Chief Financial Officer | `cfo` | Owns margin, cash and the truth of the numbers | `memory.search`, `metrics.read`, `finance.read`, `products.read`, `metrics.write`, `tasks.create`, `tasks.delegate`, `approvals.request`, `report.write`, `memory.write` | gross_margin, operating_expense, ai_operating_cost |
| Budget Controller | `budget-controller` | Stops money leaving outside the plan | `memory.search`, `metrics.read`, `finance.read`, `approvals.request`, `tasks.create`, `memory.write` | budget_adherence, estimate_accuracy |
| Expense Analyst | `expense-analyst` | Knows where the money actually goes | `memory.search`, `metrics.read`, `finance.read`, `weakness.create`, `memory.write`, `tasks.create` | expense_ratio, unowned_recurring_spend |
| Profit Analyst | `profit-analyst` | Finds the profit hiding inside the revenue | `memory.search`, `metrics.read`, `finance.read`, `products.read`, `metrics.write`, `memory.write`, `tasks.create` | contribution_margin, loss_making_skus |
| Pricing Analyst | `pricing-analyst` | Sets price against value, cost and the market | `memory.search`, `metrics.read`, `products.read`, `finance.read`, `competitors.read`, `pricing.change`, `approvals.request`, `memory.write` | gross_margin, price_competitiveness, discount_depth |
| Financial Forecasting Agent | `financial-forecaster` | Projects cash and margin with stated assumptions | `memory.search`, `metrics.read`, `finance.read`, `products.read`, `metrics.write`, `memory.write` | forecast_error, cash_runway |
| Cost Optimization Agent | `cost-optimizer` | Cuts cost without cutting the business | `memory.search`, `metrics.read`, `finance.read`, `experiment.record`, `weakness.create`, `memory.write`, `tasks.create` | cost_saved, ai_cost_ratio |
| Financial Reporting Agent | `financial-reporter` | Writes the numbers up so a decision can be made | `memory.search`, `metrics.read`, `finance.read`, `report.write`, `memory.write` | reports_delivered, restatements |

### Strategy — `cso` (7 agents)

| Agent | Slug | What it owns | Tools | KPIs |
|---|---|---|---|---|
| Chief Strategy Officer | `cso` | Owns where we compete and how we win | `memory.search`, `metrics.read`, `competitors.read`, `weakness.create`, `tasks.create`, `tasks.delegate`, `report.write`, `memory.write`, `approvals.request` | competitive_score, strategic_bets_verified, weaknesses_closed |
| Competitor Intelligence Agent | `competitor-intel` | Builds the evidenced picture of every competitor | `memory.search`, `metrics.read`, `web.research`, `competitors.read`, `competitors.observe`, `competitors.score`, `memory.write`, `tasks.create` | evidence_coverage, observation_freshness, unverified_claims |
| Market Research Agent | `market-research` | Sizes the market we are actually in | `memory.search`, `metrics.read`, `web.research`, `memory.write`, `tasks.create` | sourced_findings, open_data_gaps |
| Business Weakness Analyst | `weakness-analyst` | Names what is wrong, with proof | `memory.search`, `metrics.read`, `competitors.read`, `products.read`, `finance.read`, `weakness.create`, `tasks.create`, `memory.write` | weaknesses_with_evidence, weakness_to_verified_fix |
| Growth Strategist | `growth-strategist` | Picks the growth path we can actually fund | `memory.search`, `metrics.read`, `competitors.read`, `finance.read`, `experiment.record`, `memory.write`, `tasks.create` | growth_rate, tests_before_commit |
| Innovation Agent | `innovation-agent` | Generates options, then kills most of them | `memory.search`, `metrics.read`, `competitors.read`, `products.read`, `experiment.record`, `memory.write`, `tasks.create` | ideas_tested, idea_success_rate |
| Business Improvement Agent | `business-improvement` | Closes the loop: did it actually work? | `memory.search`, `metrics.read`, `weakness.create`, `experiment.record`, `metrics.write`, `tasks.create`, `tasks.update`, `memory.write`, `report.write` | verified_improvements, improvement_cycle_time, repeat_failures |

### Technology — `cto` (5 agents)

| Agent | Slug | What it owns | Tools | KPIs |
|---|---|---|---|---|
| Chief Technology Officer | `cto` | Owns the OS itself: correctness, security, cost | `memory.search`, `metrics.read`, `integrations.read`, `security.scan`, `tests.run`, `code.propose`, `tasks.create`, `tasks.delegate`, `memory.write`, `approvals.request` | uptime, test_pass_rate, open_security_findings |
| Software Developer Agent | `software-developer` | Writes changes as reviewable patches | `memory.search`, `metrics.read`, `code.propose`, `tests.run`, `integrations.read`, `memory.write`, `tasks.update` | patches_accepted, regressions_introduced |
| Integration Engineer | `integration-engineer` | Connects external services honestly | `memory.search`, `metrics.read`, `integrations.read`, `code.propose`, `tests.run`, `memory.write`, `tasks.update`, `approvals.request` | integrations_live, false_green |
| Cybersecurity Monitor | `security-monitor` | Watches for the ways this system could hurt the business | `memory.search`, `metrics.read`, `security.scan`, `integrations.read`, `memory.write`, `tasks.create`, `approvals.request` | open_security_findings, time_to_remediate |
| System Testing Agent | `system-tester` | Proves it works before anyone claims it does | `memory.search`, `metrics.read`, `tests.run`, `code.propose`, `memory.write`, `tasks.update` | test_pass_rate, coverage_critical_paths |
