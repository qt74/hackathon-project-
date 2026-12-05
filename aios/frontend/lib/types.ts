/** Response shapes, mirroring the backend's API. */

export interface MetricRow {
  value: number | null;
  unit: string | null;
  data_quality: string;
  change_pct: number | null;
  direction: 'up' | 'down' | 'flat' | 'unknown';
  available: boolean;
}

export interface MetricsPayload {
  snapshot: Record<string, MetricRow>;
  core_metrics: string[];
  available: string[];
  unavailable: string[];
  legend: Record<string, string>;
}

export interface MetricSeries {
  metric_key: string;
  window_days: number;
  points: Array<{
    period_start: string;
    value: number;
    unit: string | null;
    data_quality: string;
    source: string | null;
  }>;
  latest: { value: number; data_quality: string } | null;
  change_pct: number | null;
  direction: string;
  available: boolean;
}

export interface Kpi {
  key: string;
  label: string;
  unit: string;
  direction: string;
}

export interface AgentCard {
  id: string;
  slug: string;
  name: string;
  name_ar: string;
  department_key: string;
  role_title: string;
  seniority: string;
  reports_to: string | null;
  status: string;
  enabled: boolean;
  current_task_id: string | null;
  runs_total: number;
  runs_failed: number;
  success_rate_pct: number | null;
  tokens_total: number;
  cost_total_qar: number;
  cost_per_run_qar: number | null;
  last_run_at: string | null;
  kpis: Kpi[];
  tools: string[];
}

export interface AgentDetail extends AgentCard {
  system_prompt: string;
  responsibilities: string[];
  permissions: string[];
  memory_scopes: string[];
  input_schema: unknown;
  output_schema: unknown;
  escalation: { escalate_when: string[] };
  model_pref: string;
  temperature: number;
  max_retries: number;
  recent_runs: Array<{
    id: string;
    status: string;
    created_at: string;
    provider: string | null;
    model: string | null;
    tokens_in: number;
    tokens_out: number;
    cost_qar: number;
    latency_ms: number | null;
    error: string | null;
    summary: string;
    simulated: boolean;
    envelope_problems: string[];
  }>;
  recent_tasks: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    created_at: string;
    cost_actual_qar: number;
  }>;
}

export interface Department {
  key: string;
  name: string;
  name_ar: string;
  mandate: string;
  mandate_ar: string;
  colour: string;
  sort_order: number;
  headcount: number;
  working: number;
  cost_total_qar: number;
  agents: AgentCard[];
}

export interface OrgPayload {
  brain: { slug: string; label: string; label_ar: string; status: string; active_agents: number };
  departments: Department[];
  totals: {
    departments: number;
    agents: number;
    enabled: number;
    working: number;
    catalogue_headcount: number;
  };
}

export interface HealthFlag {
  severity: string;
  area: string;
  statement: string;
  evidence: string;
  owner_agent: string;
  metric_key: string | null;
}

export interface InventoryItem {
  sku: string;
  name: string;
  category: string;
  stock_on_hand: number;
  units_sold_30d: number;
  daily_velocity: number;
  cover_days: number | null;
  reorder_point: number;
  lead_time_days?: number;
  cash_tied_qar: number;
  data_quality: string;
  severity: string;
  suggested_order_units?: number;
  suggested_order_cost_qar?: number;
  stockout_in_days?: number | null;
}

export interface MarginRow {
  sku: string;
  name: string;
  category: string;
  price_qar: number;
  cost_qar: number;
  unit_margin_qar: number;
  margin_pct: number;
  units_30d: number;
  contribution_30d_qar: number;
  data_quality: string;
}

export interface OperationsPayload {
  inventory: {
    skus: number;
    in_stock_rate_pct: number;
    total_stock_value_qar: number;
    reorder_now: InventoryItem[];
    reorder_total_cost_qar: number;
    dead_stock: InventoryItem[];
    dead_stock_value_qar: number;
    no_sales_history: InventoryItem[];
    assumptions: Record<string, unknown>;
    data_quality: Record<string, number>;
  };
  margin: MarginPayload;
}

export interface MarginPayload {
  revenue_30d_qar: number;
  cogs_30d_qar: number;
  gross_profit_30d_qar: number;
  gross_margin_pct: number | null;
  top_contributors: MarginRow[];
  top10_share_pct: number | null;
  loss_making_skus: MarginRow[];
  thin_margin_skus: MarginRow[];
  skus_missing_cost_or_price: Array<{ sku: string; name: string }>;
  method: string;
}

export interface Objective {
  id: string;
  title: string;
  metric_key: string | null;
  baseline: number | null;
  target: number | null;
  current: number | null;
  unit: string | null;
  progress_pct: number | null;
  priority: string;
  horizon: string;
  status: string;
}

export interface BudgetPosition {
  currency: string;
  daily_limit: number;
  daily_spent: number;
  daily_remaining: number;
  daily_hard_stop: boolean;
  daily_paused: boolean;
  monthly_limit: number;
  monthly_spent: number;
  monthly_remaining: number;
  monthly_hard_stop: boolean;
  monthly_paused: boolean;
  period_day: string;
  period_month: string;
}

export interface Assessment {
  assessed_at: string;
  objectives: Objective[];
  health: {
    computed_at: string;
    inventory: OperationsPayload['inventory'];
    margin: MarginPayload;
    metrics: Record<string, MetricRow>;
    flags: HealthFlag[];
  };
  competitive: {
    us_total: number | null;
    us_coverage: number | null;
    leader: string | null;
    leader_total: number | null;
    competitors_scored: number;
  };
  improvement: ImprovementFunnel;
  budget: BudgetPosition;
  open_tasks: number;
  open_tasks_by_status: Record<string, number>;
  pending_approvals: Array<{ id: string; title: string; kind: string; estimated_cost_qar: number }>;
  data_gaps: string[];
}

export interface ImprovementFunnel {
  weaknesses_total: number;
  weaknesses_by_status: Record<string, number>;
  experiments_total: number;
  experiments_by_verdict: Record<string, number>;
  verified_improvements: number;
  failed_attempts: number;
  inconclusive: number;
  tasks_total: number;
  tasks_by_status: Record<string, number>;
  cycle_note: string;
}

export interface Evidence {
  observation: string;
  rating: number | null;
  url: string | null;
  note: string | null;
  kind: string;
  observed_at: string;
  confidence: number;
  collected_by: string;
}

export interface DimensionScore {
  label: string;
  label_ar: string;
  weight: number;
  criteria: string;
  freshness_days: number;
  observations: number;
  evidence: Evidence[];
  rating: number | null;
  points: number | null;
  status: string;
}

export interface EntityScore {
  competitor_id: string;
  name?: string;
  method_version: string;
  computed_at: string;
  total: number | null;
  total_basis: string;
  coverage: number | null;
  covered_weight: number;
  observations_used: number;
  observations_excluded: Record<string, number>;
  scorecard: Record<string, DimensionScore>;
  reliability: string;
}

export interface Scorecard {
  us: EntityScore;
  competitors: EntityScore[];
  dimensions: Array<{
    key: string;
    label: string;
    label_ar: string;
    weight: number;
    criteria: string;
    freshness_days: number;
  }>;
  method_version: string;
  note: string;
}

export interface Weakness {
  id: string;
  title: string;
  dimension: string | null;
  description: string;
  evidence: Evidence[];
  competitor_comparison: string | null;
  business_impact: string | null;
  impact_score: number;
  effort_score: number;
  recommended_solution: string | null;
  implementation_cost_qar: number | null;
  owner_agent_slug: string | null;
  priority: string;
  expected_outcome: string | null;
  verification_method: string | null;
  verification_metric: string | null;
  status: string;
  created_at: string;
  complete: boolean;
}

export interface Task {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  progress: number;
  department_key: string | null;
  agent_slug: string | null;
  requested_by: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  review_notes: string | null;
  error: string | null;
  attempts: number;
  cost_estimate_qar: number;
  cost_actual_qar: number;
  approval_id: string | null;
  objective_id: string | null;
  workflow_run_id: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface Approval {
  id: string;
  kind: string;
  title: string;
  summary: string;
  rationale: string | null;
  risk: string;
  estimated_cost_qar: number;
  reversible: boolean;
  payload: Record<string, unknown>;
  requested_by: string;
  status: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface WorkflowNode {
  key: string;
  label: string;
  next: string | null;
  retries: number;
}

export interface WorkflowRun {
  id: string;
  workflow_id: string;
  status: string;
  trigger: string;
  triggered_by: string;
  cost_qar: number;
  error: string | null;
  steps: number;
  node_log: Array<{
    node: string;
    label: string;
    attempt: number;
    ok: boolean;
    error: string | null;
    ms: number;
    started_at: string;
    cost_so_far_qar: number;
  }>;
  created_at: string;
  finished_at: string | null;
}

export interface Workflow {
  id: string;
  key: string;
  name: string;
  description: string;
  cadence: string;
  schedule_cron: string | null;
  enabled: boolean;
  builtin: boolean;
  definition: { key: string; name: string; entry: string; nodes: WorkflowNode[]; description: string };
  max_runs_per_day: number;
  runs_today: number;
  cost_cap_qar: number;
  retry_policy: Record<string, unknown>;
  notify: Record<string, boolean>;
  last_run_at: string | null;
}

export interface MemoryDoc {
  id: string;
  kind: string;
  title: string;
  locale: string;
  source: string;
  source_url: string | null;
  confidence: number;
  data_quality: string;
  access_level: string;
  tags: string[];
  chars: number;
  chunks: number;
  updated_at: string;
}

export interface Integration {
  provider: string;
  category: string;
  status: string;
  required_env: string[];
  missing_env: string[];
  capabilities: string[];
  cost_model: string | null;
  docs_url: string | null;
  blocked_without: string | null;
}

export interface SystemStatus {
  app: string;
  env: string;
  currency: string;
  database: { ok: boolean; pgvector: boolean };
  pgvector: boolean;
  embeddings: { provider: string; model: string; dimensions: number; semantic: boolean; note: string };
  providers: Array<{ provider: string; available: boolean; is_offline_fallback: boolean; selected: boolean }>;
  configured_providers: string[];
  scheduler_enabled: boolean;
  emergency_stop: boolean;
  budget: BudgetPosition;
  agents_in_catalogue: number;
  tools_registered: number;
  tools_needing_credentials: string[];
  improvement: ImprovementFunnel;
  config_problems: string[];
  honesty_note: string;
}

export interface ContentAsset {
  id: string;
  kind: string;
  title: string;
  locale: string;
  stage: string;
  status: string;
  product_sku: string | null;
  cost_estimate_qar: number;
  cost_actual_qar: number;
  approval_id: string | null;
  body: string | null;
  prompt: string | null;
  asset_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Competitor {
  id: string;
  name: string;
  website: string | null;
  tier: string;
  is_self: boolean;
  active: boolean;
  notes: string | null;
  observations: number;
  dimensions_covered: string[];
  evidenced: number;
  demonstration_data: boolean;
}

export interface Experiment {
  id: string;
  hypothesis: string;
  action_taken: string | null;
  metric_key: string | null;
  baseline: { value: number | null; captured_at: string; data_quality: string } | null;
  result: Record<string, unknown> | null;
  verdict: string;
  learning: string | null;
  weakness_id: string | null;
  started_at: string;
  ended_at: string | null;
}

export interface Report {
  id: string;
  kind: string;
  title: string;
  summary: string;
  generated_by: string;
  created_at: string;
  period_start: string | null;
  period_end: string | null;
  body_md?: string;
  body_md_ar?: string;
  data?: Record<string, unknown>;
}

export interface AuditEntry {
  id: string;
  created_at: string;
  actor_type: string;
  actor_id: string;
  action: string;
  entity: string | null;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  name_ar: string | null;
  category: string | null;
  cost_qar: number;
  price_qar: number;
  margin_pct: number | null;
  stock_on_hand: number;
  reorder_point: number;
  units_sold_30d: number;
  data_quality: string;
  active: boolean;
}

export interface SecurityScan {
  scanned_at: string;
  environment: string;
  findings: Array<{ severity: string; check: string; statement: string; fix: string; evidence: string }>;
  counts: Record<string, number>;
  passed: boolean;
  checks_run: string[];
}

export interface Campaign {
  id: string;
  name: string;
  objective: string | null;
  channel: string;
  locale: string;
  status: string;
  budget_qar: number;
  spent_qar: number;
  kpis: Record<string, unknown>;
  performance: Record<string, unknown>;
  brief: Record<string, unknown>;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Personal workspace
// ---------------------------------------------------------------------------
export type Area = 'life' | 'study' | 'business' | 'money' | 'admin' | 'health';

export interface PersonalTask {
  id: string;
  title: string;
  notes: string | null;
  area: Area;
  status: 'inbox' | 'todo' | 'doing' | 'blocked' | 'done' | 'dropped';
  priority: string;
  energy: string;
  estimate_minutes: number;
  actual_minutes: number | null;
  due_at: string | null;
  fixed_start: string | null;
  recurrence: string | null;
  source: string;
  origin_agent: string | null;
  blocked_reason: string | null;
  goal_id: string | null;
  done_at: string | null;
  created_at: string;
}

export interface PlanBlock {
  kind: 'task' | 'study' | 'commitment';
  task_id: string | null;
  title: string;
  area: string;
  start: string;
  end: string;
  minutes: number;
  partial?: boolean;
  remaining_minutes?: number;
  estimate_minutes?: number;
  score?: number;
  why?: string[];
}

export interface PlanStats {
  available_minutes: number;
  committed_minutes: number;
  planned_minutes: number;
  study_minutes: number;
  free_minutes_left: number;
  overflow_minutes: number;
  unfinished_minutes: number;
  tasks_considered: number;
  tasks_scheduled: number;
  tasks_started_not_finished: number;
  tasks_unscheduled: number;
}

export interface DayPlan {
  plan_date: string;
  timezone: string;
  is_rest_day: boolean;
  blocks: PlanBlock[];
  unscheduled: Array<{
    task_id: string; title: string; area: string; minutes: number;
    priority?: string; reason: string;
  }>;
  stats: PlanStats;
  method: string;
}

export interface Attention {
  severity: 'high' | 'medium' | 'low';
  area: string;
  statement: string;
  evidence: string;
}

export interface Triage {
  today: string;
  open_total: number;
  by_area: Record<string, number>;
  by_status: Record<string, number>;
  inbox: Array<Record<string, unknown>>;
  overdue: Array<{ task_id: string; title: string; overdue_days: number; area: string }>;
  due_today: Array<{ task_id: string; title: string; area: string }>;
  due_this_week: Array<{ task_id: string; title: string; days_away: number }>;
  stale: Array<{ task_id: string; title: string; age_days: number }>;
  oversized: Array<{ task_id: string; title: string; estimate_minutes: number }>;
  blocked: Array<{ task_id: string; title: string; blocked_reason: string | null }>;
  goals_without_tasks: Array<{ goal_id: string; title: string; area: string }>;
  thresholds: { stale_after_days: number; oversized_over_minutes: number };
}

export interface StudyState {
  today: string;
  subjects: Array<{
    subject_id: string; name: string; exam_date: string | null;
    days_to_exam: number | null; topics: number; topics_shaky: number;
    due_now: number; minutes_this_week: number; weekly_target_minutes: number;
    target_met_pct: number | null; data_quality: string;
  }>;
  due_count: number;
  due_minutes: number;
  due: Array<{
    topic_id: string; subject_id: string; subject: string; name: string;
    confidence: number; lapses: number; reps: number; never_reviewed: boolean;
    overdue_days: number | null; estimate_minutes: number;
  }>;
  minutes_this_week: number;
  weekly_target_minutes: number;
  study_streak_days: number;
  shaky_topics: StudyState['due'];
  data_quality: string;
  note: string;
}

export interface MoneyState {
  today: string;
  currency: string;
  month_to_date_qar: number;
  same_point_last_month_qar: number;
  change_vs_last_month_pct: number | null;
  budget_qar: number | null;
  budget_remaining_qar: number | null;
  budget_used_pct: number | null;
  budget_data_quality: string;
  projected_month_end_qar: number;
  projection_data_quality: string;
  projection_method: string;
  by_category: Array<{ category: string; amount_qar: number }>;
  biggest_category: { category: string; amount_qar: number } | null;
  commitments_total_monthly_qar: number;
  due_soon: Commitment[];
  overdue: Commitment[];
  due_soon_total_qar: number;
  data_quality: string;
  note: string;
}

export interface Commitment {
  commitment_id?: string;
  id?: string;
  name: string;
  amount_qar: number;
  category: string;
  cadence: string;
  due_on?: string;
  next_due_on?: string;
  days_away?: number;
  auto_pay: boolean;
  active?: boolean;
  note?: string | null;
}

export interface Brief {
  date: string;
  timezone: string;
  greeting_name: string | null;
  is_rest_day: boolean;
  top_three: Array<{
    task_id: string; title: string; area: string; priority: string;
    estimate_minutes: number; due_at: string | null; score: number; why: string[];
  }>;
  needs_attention: Attention[];
  plan: DayPlan;
  tasks: Triage;
  study: StudyState;
  money: MoneyState;
  business: PersonalBusiness | null;
  housekeeping: {
    recurring_tasks_created: Array<{ title: string; due_on: string }>;
    automatic_payments_recorded: Array<{ name: string; charged_on: string; amount_qar: number }>;
  };
  narrative: string;
  narrative_simulated: boolean;
}

export interface PersonalBusiness {
  configured?: boolean;
  error?: string;
  flags?: Array<{ severity: string; area: string; statement: string; evidence: string;
                  owner_agent?: string }>;
  flag_count?: number;
  high_flags?: Array<{ statement: string; evidence: string }>;
  competitive?: {
    us_total: number | null; us_coverage: number | null;
    leader_name: string | null; leader_total: number | null; gap: number | null;
  };
  approvals_waiting?: Array<{
    approval_id: string; kind: string; title: string;
    estimated_cost_qar: number; waiting_hours: number;
  }>;
  has_open_company_work?: boolean;
  data_quality?: string;
  note?: string;
  tasks_created?: Array<{ title: string; severity: string; evidence: string }>;
}

export interface TeamMember {
  slug: string;
  name: string;
  name_ar: string;
  area: Area;
  role_title: string;
  role_title_ar: string;
  does: string[];
  does_ar: string[];
  runs_when: string;
  runs_when_ar: string;
  tools: Array<{ key: string; what: string; what_ar: string }>;
  needs_provider_for: string;
  needs_provider_for_ar: string;
  enabled: boolean;
  status: string;
  runs_total: number;
  cost_total_qar: number;
  last_run_at: string | null;
}

export interface AgentRunResult {
  run_id: string;
  agent: { slug: string; name: string; name_ar: string; area: string };
  computed: Record<string, unknown>;
  envelope: {
    summary: string;
    confidence: number;
    data_gaps: string[];
    artifact?: Record<string, unknown>;
    recommendations?: Array<Record<string, unknown>>;
  };
  simulated: boolean;
  provider: string;
  model: string;
  cost_qar: number;
  cost_estimated: boolean;
  latency_ms: number;
  error: string | null;
}

export interface PersonalProfile {
  display_name: string | null;
  timezone: string;
  locale: string;
  day_start: string;
  day_end: string;
  deep_work_start: string | null;
  deep_work_end: string | null;
  focus_block_minutes: number;
  break_minutes: number;
  study_minutes_target: number;
  rest_days: number[];
  monthly_budget_qar: number | null;
  weekday_names: string[];
}

export interface WeekView {
  start: string;
  end: string;
  days: Array<{
    date: string; weekday: string; is_rest_day: boolean;
    due: Array<{ task_id: string; title: string; area: string; priority: string }>;
    commitments: Array<{ task_id: string; title: string; start: string }>;
    committed_minutes: number;
  }>;
  overdue_count: number;
  capacity_minutes: number;
  booked_minutes: number;
  load_pct: number | null;
  backlog_minutes: number;
  goals: Array<{
    goal_id: string; title: string; area: string; target_date: string | null;
    days_left: number | null; open_tasks: number; progress_note: string | null;
  }>;
  goals_adrift: Array<{ goal_id: string; title: string }>;
}

export interface DayReview {
  plan_date: string;
  had_plan: boolean;
  planned_tasks: number;
  completed_from_plan: number;
  missed_from_plan: number;
  completed_off_plan: number;
  completion_rate_pct: number | null;
  minutes_done: number;
  missed: Array<{ task_id: string; title: string }>;
  off_plan: Array<{ task_id: string; title: string; area: string }>;
}
