-- AI Company OS — initial schema
-- GENERATED from app/models.py by scripts/manage.py gen-migration.
-- Do not hand-edit: change the models and regenerate.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- pgvector is optional. If present, memory_chunks.embedding can be migrated
-- to a vector column; the application detects it at runtime.
-- CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE audit_log (
	business_id UUID, 
	actor_type VARCHAR(16) NOT NULL, 
	actor_id VARCHAR(320), 
	action VARCHAR(64) NOT NULL, 
	entity VARCHAR(64), 
	entity_id VARCHAR(64), 
	before JSONB, 
	after JSONB, 
	ip VARCHAR(64), 
	user_agent VARCHAR(300), 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id)
);

CREATE INDEX ix_audit_log_created_at ON audit_log (created_at);
CREATE INDEX ix_audit_log_action ON audit_log (action);
CREATE INDEX ix_audit_log_business_id ON audit_log (business_id);

CREATE TABLE businesses (
	slug VARCHAR(64) NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	name_ar VARCHAR(200), 
	industry VARCHAR(120) NOT NULL, 
	market VARCHAR(120) NOT NULL, 
	currency VARCHAR(8) NOT NULL, 
	locales JSONB NOT NULL, 
	timezone VARCHAR(64) NOT NULL, 
	brand JSONB NOT NULL, 
	profile JSONB NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (slug)
);

CREATE INDEX ix_businesses_created_at ON businesses (created_at);

CREATE TABLE activity_events (
	business_id UUID NOT NULL, 
	event_type VARCHAR(48) NOT NULL, 
	level VARCHAR(16) NOT NULL, 
	agent_slug VARCHAR(64), 
	department_key VARCHAR(16), 
	task_id UUID, 
	message TEXT NOT NULL, 
	message_ar TEXT, 
	data JSONB NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_activity_events_business_id ON activity_events (business_id);
CREATE INDEX ix_activity_events_created_at ON activity_events (created_at);
CREATE INDEX ix_activity_events_event_type ON activity_events (event_type);
CREATE INDEX ix_activity_events_agent_slug ON activity_events (agent_slug);
CREATE INDEX ix_activity_events_task_id ON activity_events (task_id);

CREATE TABLE agents (
	business_id UUID NOT NULL, 
	slug VARCHAR(64) NOT NULL, 
	name VARCHAR(160) NOT NULL, 
	name_ar VARCHAR(160), 
	department_key VARCHAR(16) NOT NULL, 
	role_title VARCHAR(200) NOT NULL, 
	seniority VARCHAR(16) NOT NULL, 
	reports_to VARCHAR(64), 
	system_prompt TEXT NOT NULL, 
	responsibilities JSONB NOT NULL, 
	tools JSONB NOT NULL, 
	permissions JSONB NOT NULL, 
	memory_scopes JSONB NOT NULL, 
	input_schema JSONB NOT NULL, 
	output_schema JSONB NOT NULL, 
	kpis JSONB NOT NULL, 
	escalation JSONB NOT NULL, 
	model_pref VARCHAR(64), 
	max_retries INTEGER NOT NULL, 
	temperature NUMERIC(3, 2) NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	enabled BOOLEAN NOT NULL, 
	current_task_id UUID, 
	runs_total INTEGER NOT NULL, 
	runs_failed INTEGER NOT NULL, 
	tokens_total INTEGER NOT NULL, 
	cost_total_qar NUMERIC(14, 4) NOT NULL, 
	last_run_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_agent_slug UNIQUE (business_id, slug), 
	CONSTRAINT ck_agent_status CHECK (status in ('idle','working','reviewing','awaiting_approval','completed','failed','paused','disabled')), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_agents_department_key ON agents (department_key);
CREATE INDEX ix_agents_status ON agents (status);
CREATE INDEX ix_agents_business_id ON agents (business_id);
CREATE INDEX ix_agents_created_at ON agents (created_at);

CREATE TABLE budgets (
	business_id UUID NOT NULL, 
	scope VARCHAR(16) NOT NULL, 
	period_start TIMESTAMP WITH TIME ZONE NOT NULL, 
	period_end TIMESTAMP WITH TIME ZONE NOT NULL, 
	limit_qar NUMERIC(14, 4) NOT NULL, 
	spent_qar NUMERIC(14, 4) NOT NULL, 
	hard_stop BOOLEAN NOT NULL, 
	paused BOOLEAN NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_budget_period UNIQUE (business_id, scope, period_start), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_budgets_created_at ON budgets (created_at);
CREATE INDEX ix_budgets_business_id ON budgets (business_id);

CREATE TABLE campaigns (
	business_id UUID NOT NULL, 
	name VARCHAR(240) NOT NULL, 
	objective TEXT, 
	channel VARCHAR(48) NOT NULL, 
	locale VARCHAR(8) NOT NULL, 
	start_date DATE, 
	end_date DATE, 
	budget_qar NUMERIC(14, 2) NOT NULL, 
	spent_qar NUMERIC(14, 2) NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	kpis JSONB NOT NULL, 
	performance JSONB NOT NULL, 
	brief JSONB NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_campaigns_created_at ON campaigns (created_at);
CREATE INDEX ix_campaigns_status ON campaigns (status);
CREATE INDEX ix_campaigns_business_id ON campaigns (business_id);

CREATE TABLE competitors (
	business_id UUID NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	website TEXT, 
	market VARCHAR(120) NOT NULL, 
	tier VARCHAR(16) NOT NULL, 
	notes TEXT, 
	is_self BOOLEAN NOT NULL, 
	active BOOLEAN NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_competitor_name UNIQUE (business_id, name), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_competitors_created_at ON competitors (created_at);
CREATE INDEX ix_competitors_business_id ON competitors (business_id);

CREATE TABLE departments (
	business_id UUID NOT NULL, 
	key VARCHAR(16) NOT NULL, 
	name VARCHAR(120) NOT NULL, 
	name_ar VARCHAR(120), 
	mandate TEXT, 
	mandate_ar TEXT, 
	colour VARCHAR(16) NOT NULL, 
	sort_order INTEGER NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_department_key UNIQUE (business_id, key), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_departments_business_id ON departments (business_id);
CREATE INDEX ix_departments_created_at ON departments (created_at);

CREATE TABLE integrations (
	business_id UUID NOT NULL, 
	provider VARCHAR(48) NOT NULL, 
	category VARCHAR(32) NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	required_env JSONB NOT NULL, 
	capabilities JSONB NOT NULL, 
	config JSONB NOT NULL, 
	docs_url TEXT, 
	cost_model TEXT, 
	last_checked_at TIMESTAMP WITH TIME ZONE, 
	last_error TEXT, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_integration_provider UNIQUE (business_id, provider), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_integrations_business_id ON integrations (business_id);
CREATE INDEX ix_integrations_status ON integrations (status);
CREATE INDEX ix_integrations_created_at ON integrations (created_at);

CREATE TABLE memory_docs (
	business_id UUID NOT NULL, 
	kind VARCHAR(32) NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	body TEXT NOT NULL, 
	locale VARCHAR(8) NOT NULL, 
	source VARCHAR(64) NOT NULL, 
	source_url TEXT, 
	confidence NUMERIC(4, 3) NOT NULL, 
	access_level VARCHAR(16) NOT NULL, 
	data_quality VARCHAR(16) NOT NULL, 
	tags JSONB NOT NULL, 
	meta JSONB NOT NULL, 
	valid_until TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_memory_docs_kind ON memory_docs (kind);
CREATE INDEX ix_memory_docs_created_at ON memory_docs (created_at);
CREATE INDEX ix_memory_docs_business_id ON memory_docs (business_id);

CREATE TABLE metrics (
	business_id UUID NOT NULL, 
	metric_key VARCHAR(64) NOT NULL, 
	period_start TIMESTAMP WITH TIME ZONE NOT NULL, 
	period_end TIMESTAMP WITH TIME ZONE NOT NULL, 
	grain VARCHAR(16) NOT NULL, 
	value NUMERIC(18, 4), 
	unit VARCHAR(24) NOT NULL, 
	data_quality VARCHAR(16) NOT NULL, 
	source VARCHAR(64) NOT NULL, 
	note TEXT, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_metric_point UNIQUE (business_id, metric_key, period_start, grain), 
	CONSTRAINT ck_metric_quality CHECK (data_quality in ('actual','estimate','target','unavailable','seed_sample')), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_metrics_business_id ON metrics (business_id);
CREATE INDEX ix_metrics_created_at ON metrics (created_at);
CREATE INDEX ix_metrics_metric_key ON metrics (metric_key);

CREATE TABLE objectives (
	business_id UUID NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	description TEXT, 
	metric_key VARCHAR(64), 
	baseline_value NUMERIC(18, 4), 
	target_value NUMERIC(18, 4), 
	unit VARCHAR(32), 
	horizon VARCHAR(24) NOT NULL, 
	owner_department VARCHAR(16), 
	priority VARCHAR(4) NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_objectives_created_at ON objectives (created_at);
CREATE INDEX ix_objectives_business_id ON objectives (business_id);

CREATE TABLE products (
	business_id UUID NOT NULL, 
	sku VARCHAR(64) NOT NULL, 
	name VARCHAR(240) NOT NULL, 
	name_ar VARCHAR(240), 
	category VARCHAR(120), 
	brand VARCHAR(120), 
	cost_qar NUMERIC(12, 2), 
	price_qar NUMERIC(12, 2), 
	stock_on_hand INTEGER NOT NULL, 
	reorder_point INTEGER NOT NULL, 
	units_sold_30d INTEGER NOT NULL, 
	attributes JSONB NOT NULL, 
	data_quality VARCHAR(16) NOT NULL, 
	active BOOLEAN NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_product_sku UNIQUE (business_id, sku), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_products_business_id ON products (business_id);
CREATE INDEX ix_products_created_at ON products (created_at);

CREATE TABLE reports (
	business_id UUID NOT NULL, 
	kind VARCHAR(16) NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	period_start TIMESTAMP WITH TIME ZONE, 
	period_end TIMESTAMP WITH TIME ZONE, 
	summary TEXT NOT NULL, 
	body_md TEXT NOT NULL, 
	body_md_ar TEXT, 
	data JSONB NOT NULL, 
	generated_by VARCHAR(64) NOT NULL, 
	workflow_run_id UUID, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_reports_business_id ON reports (business_id);
CREATE INDEX ix_reports_kind ON reports (kind);
CREATE INDEX ix_reports_created_at ON reports (created_at);

CREATE TABLE settings (
	business_id UUID NOT NULL, 
	key VARCHAR(64) NOT NULL, 
	value JSONB NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_setting_key UNIQUE (business_id, key), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_settings_business_id ON settings (business_id);
CREATE INDEX ix_settings_created_at ON settings (created_at);

CREATE TABLE spend_ledger (
	business_id UUID NOT NULL, 
	kind VARCHAR(24) NOT NULL, 
	provider VARCHAR(32), 
	model VARCHAR(80), 
	amount_qar NUMERIC(14, 6) NOT NULL, 
	tokens_in INTEGER NOT NULL, 
	tokens_out INTEGER NOT NULL, 
	agent_slug VARCHAR(64), 
	task_id UUID, 
	approval_id UUID, 
	note TEXT, 
	estimated BOOLEAN NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_spend_ledger_task_id ON spend_ledger (task_id);
CREATE INDEX ix_spend_ledger_business_id ON spend_ledger (business_id);
CREATE INDEX ix_spend_ledger_created_at ON spend_ledger (created_at);
CREATE INDEX ix_spend_ledger_agent_slug ON spend_ledger (agent_slug);

CREATE TABLE users (
	business_id UUID, 
	email VARCHAR(320) NOT NULL, 
	password_hash VARCHAR(255) NOT NULL, 
	full_name VARCHAR(200), 
	role VARCHAR(32) NOT NULL, 
	locale VARCHAR(8) NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	last_login_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_user_role CHECK (role in ('owner','admin','operator','analyst','viewer')), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	UNIQUE (email)
);

CREATE INDEX ix_users_created_at ON users (created_at);
CREATE INDEX ix_users_business_id ON users (business_id);

CREATE TABLE weaknesses (
	business_id UUID NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	dimension VARCHAR(48), 
	description TEXT NOT NULL, 
	evidence JSONB NOT NULL, 
	competitor_comparison TEXT, 
	business_impact TEXT, 
	impact_score NUMERIC(5, 2) NOT NULL, 
	effort_score NUMERIC(5, 2) NOT NULL, 
	recommended_solution TEXT, 
	implementation_cost_qar NUMERIC(14, 2), 
	owner_agent_slug VARCHAR(64), 
	priority VARCHAR(4) NOT NULL, 
	expected_outcome TEXT, 
	verification_method TEXT, 
	verification_metric VARCHAR(64), 
	status VARCHAR(24) NOT NULL, 
	task_id UUID, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_weakness_status CHECK (status in ('identified','approved','rejected','in_progress','implemented','measured','verified','failed')), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_weaknesses_status ON weaknesses (status);
CREATE INDEX ix_weaknesses_created_at ON weaknesses (created_at);
CREATE INDEX ix_weaknesses_business_id ON weaknesses (business_id);

CREATE TABLE workflows (
	business_id UUID NOT NULL, 
	key VARCHAR(64) NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	description TEXT, 
	cadence VARCHAR(16) NOT NULL, 
	schedule_cron VARCHAR(64), 
	enabled BOOLEAN NOT NULL, 
	builtin BOOLEAN NOT NULL, 
	definition JSONB NOT NULL, 
	max_runs_per_day INTEGER NOT NULL, 
	runs_today INTEGER NOT NULL, 
	cost_cap_qar NUMERIC(12, 2) NOT NULL, 
	retry_policy JSONB NOT NULL, 
	notify JSONB NOT NULL, 
	last_run_at TIMESTAMP WITH TIME ZONE, 
	next_run_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_workflow_key UNIQUE (business_id, key), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE
);

CREATE INDEX ix_workflows_business_id ON workflows (business_id);
CREATE INDEX ix_workflows_created_at ON workflows (created_at);

CREATE TABLE competitor_observations (
	business_id UUID NOT NULL, 
	competitor_id UUID NOT NULL, 
	dimension VARCHAR(48) NOT NULL, 
	observation TEXT NOT NULL, 
	rating NUMERIC(5, 2), 
	evidence_url TEXT, 
	evidence_note TEXT, 
	evidence_kind VARCHAR(24) NOT NULL, 
	confidence NUMERIC(4, 3) NOT NULL, 
	collected_by VARCHAR(64) NOT NULL, 
	observed_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	superseded BOOLEAN NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(competitor_id) REFERENCES competitors (id) ON DELETE CASCADE
);

CREATE INDEX ix_competitor_observations_dimension ON competitor_observations (dimension);
CREATE INDEX ix_competitor_observations_created_at ON competitor_observations (created_at);
CREATE INDEX ix_competitor_observations_business_id ON competitor_observations (business_id);
CREATE INDEX ix_competitor_observations_competitor_id ON competitor_observations (competitor_id);

CREATE TABLE competitor_scores (
	business_id UUID NOT NULL, 
	competitor_id UUID, 
	total NUMERIC(6, 2) NOT NULL, 
	coverage NUMERIC(5, 2) NOT NULL, 
	scorecard JSONB NOT NULL, 
	method_version VARCHAR(16) NOT NULL, 
	computed_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(competitor_id) REFERENCES competitors (id) ON DELETE CASCADE
);

CREATE INDEX ix_competitor_scores_competitor_id ON competitor_scores (competitor_id);
CREATE INDEX ix_competitor_scores_business_id ON competitor_scores (business_id);
CREATE INDEX ix_competitor_scores_created_at ON competitor_scores (created_at);

CREATE TABLE content_assets (
	business_id UUID NOT NULL, 
	campaign_id UUID, 
	kind VARCHAR(32) NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	locale VARCHAR(8) NOT NULL, 
	stage VARCHAR(24) NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	brief JSONB NOT NULL, 
	body TEXT, 
	prompt TEXT, 
	storyboard JSONB NOT NULL, 
	media_url TEXT, 
	provider VARCHAR(48), 
	product_sku VARCHAR(64), 
	qa JSONB NOT NULL, 
	brand_check JSONB NOT NULL, 
	approval_id UUID, 
	cost_estimate_qar NUMERIC(12, 4) NOT NULL, 
	cost_actual_qar NUMERIC(12, 4) NOT NULL, 
	published_at TIMESTAMP WITH TIME ZONE, 
	performance JSONB NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_asset_stage CHECK (stage in ('research','strategy','script','storyboard','generation','qa','brand_review','owner_approval','publishing','analysis','done')), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(campaign_id) REFERENCES campaigns (id) ON DELETE SET NULL
);

CREATE INDEX ix_content_assets_kind ON content_assets (kind);
CREATE INDEX ix_content_assets_campaign_id ON content_assets (campaign_id);
CREATE INDEX ix_content_assets_business_id ON content_assets (business_id);
CREATE INDEX ix_content_assets_created_at ON content_assets (created_at);
CREATE INDEX ix_content_assets_stage ON content_assets (stage);

CREATE TABLE daily_plans (
	user_id UUID NOT NULL, 
	plan_date DATE NOT NULL, 
	blocks JSONB NOT NULL, 
	unscheduled JSONB NOT NULL, 
	stats JSONB NOT NULL, 
	narrative TEXT, 
	narrative_simulated BOOLEAN NOT NULL, 
	review JSONB, 
	generated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_daily_plan_date UNIQUE (user_id, plan_date), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_daily_plans_plan_date ON daily_plans (plan_date);
CREATE INDEX ix_daily_plans_user_id ON daily_plans (user_id);
CREATE INDEX ix_daily_plans_created_at ON daily_plans (created_at);

CREATE TABLE experiments (
	business_id UUID NOT NULL, 
	weakness_id UUID, 
	hypothesis TEXT NOT NULL, 
	action_taken TEXT NOT NULL, 
	metric_key VARCHAR(64), 
	baseline JSONB NOT NULL, 
	result JSONB NOT NULL, 
	verdict VARCHAR(16) NOT NULL, 
	learning TEXT, 
	started_at TIMESTAMP WITH TIME ZONE, 
	ended_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_experiment_verdict CHECK (verdict in ('pending','success','failure','inconclusive')), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(weakness_id) REFERENCES weaknesses (id) ON DELETE SET NULL
);

CREATE INDEX ix_experiments_verdict ON experiments (verdict);
CREATE INDEX ix_experiments_weakness_id ON experiments (weakness_id);
CREATE INDEX ix_experiments_created_at ON experiments (created_at);
CREATE INDEX ix_experiments_business_id ON experiments (business_id);

CREATE TABLE memory_chunks (
	business_id UUID NOT NULL, 
	doc_id UUID NOT NULL, 
	ord INTEGER NOT NULL, 
	text TEXT NOT NULL, 
	tokens INTEGER NOT NULL, 
	embedding_model VARCHAR(64) NOT NULL, 
	embedding JSONB NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(doc_id) REFERENCES memory_docs (id) ON DELETE CASCADE
);

CREATE INDEX ix_memory_chunks_doc_id ON memory_chunks (doc_id);
CREATE INDEX ix_memory_chunks_created_at ON memory_chunks (created_at);
CREATE INDEX ix_memory_chunks_business_id ON memory_chunks (business_id);

CREATE TABLE personal_agent_runs (
	user_id UUID NOT NULL, 
	agent_slug VARCHAR(64) NOT NULL, 
	trigger VARCHAR(24) NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	provider VARCHAR(32), 
	model VARCHAR(80), 
	simulated BOOLEAN NOT NULL, 
	input JSONB NOT NULL, 
	output JSONB, 
	computed JSONB NOT NULL, 
	tokens_in INTEGER NOT NULL, 
	tokens_out INTEGER NOT NULL, 
	cost_qar NUMERIC(14, 4) NOT NULL, 
	latency_ms INTEGER NOT NULL, 
	error TEXT, 
	finished_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_personal_agent_runs_agent_slug ON personal_agent_runs (agent_slug);
CREATE INDEX ix_personal_agent_runs_user_id ON personal_agent_runs (user_id);
CREATE INDEX ix_personal_agent_runs_created_at ON personal_agent_runs (created_at);

CREATE TABLE personal_agents (
	user_id UUID NOT NULL, 
	slug VARCHAR(64) NOT NULL, 
	name VARCHAR(120) NOT NULL, 
	name_ar VARCHAR(120), 
	role_title VARCHAR(200) NOT NULL, 
	area VARCHAR(16) NOT NULL, 
	enabled BOOLEAN NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	tools JSONB NOT NULL, 
	runs_total INTEGER NOT NULL, 
	runs_failed INTEGER NOT NULL, 
	cost_total_qar NUMERIC(14, 4) NOT NULL, 
	last_run_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_personal_agent_slug UNIQUE (user_id, slug), 
	CONSTRAINT ck_personal_agent_status CHECK (status in ('idle','working','reviewing','waiting_approval','completed','failed','paused','disabled')), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_personal_agents_slug ON personal_agents (slug);
CREATE INDEX ix_personal_agents_created_at ON personal_agents (created_at);
CREATE INDEX ix_personal_agents_user_id ON personal_agents (user_id);

CREATE TABLE personal_goals (
	user_id UUID NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	why TEXT, 
	area VARCHAR(16) NOT NULL, 
	horizon VARCHAR(16) NOT NULL, 
	target_date DATE, 
	measure VARCHAR(200), 
	status VARCHAR(16) NOT NULL, 
	progress_note TEXT, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_personal_goals_user_id ON personal_goals (user_id);
CREATE INDEX ix_personal_goals_status ON personal_goals (status);
CREATE INDEX ix_personal_goals_created_at ON personal_goals (created_at);

CREATE TABLE personal_profiles (
	user_id UUID NOT NULL, 
	display_name VARCHAR(120), 
	timezone VARCHAR(64) NOT NULL, 
	locale VARCHAR(8) NOT NULL, 
	day_start VARCHAR(5) NOT NULL, 
	day_end VARCHAR(5) NOT NULL, 
	deep_work_start VARCHAR(5), 
	deep_work_end VARCHAR(5), 
	focus_block_minutes INTEGER NOT NULL, 
	break_minutes INTEGER NOT NULL, 
	study_minutes_target INTEGER NOT NULL, 
	rest_days JSONB NOT NULL, 
	monthly_budget_qar NUMERIC(14, 2), 
	preferences JSONB NOT NULL, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_personal_profile_user UNIQUE (user_id), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_personal_profiles_created_at ON personal_profiles (created_at);
CREATE INDEX ix_personal_profiles_user_id ON personal_profiles (user_id);

CREATE TABLE recurring_commitments (
	user_id UUID NOT NULL, 
	name VARCHAR(160) NOT NULL, 
	amount_qar NUMERIC(14, 2) NOT NULL, 
	cadence VARCHAR(16) NOT NULL, 
	category VARCHAR(32) NOT NULL, 
	next_due_on DATE NOT NULL, 
	auto_pay BOOLEAN NOT NULL, 
	active BOOLEAN NOT NULL, 
	note VARCHAR(300), 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_commitment_cadence CHECK (cadence in ('weekly','monthly','quarterly','yearly')), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_recurring_commitments_next_due_on ON recurring_commitments (next_due_on);
CREATE INDEX ix_recurring_commitments_user_id ON recurring_commitments (user_id);
CREATE INDEX ix_recurring_commitments_created_at ON recurring_commitments (created_at);

CREATE TABLE study_subjects (
	user_id UUID NOT NULL, 
	name VARCHAR(160) NOT NULL, 
	name_ar VARCHAR(160), 
	code VARCHAR(32), 
	exam_date DATE, 
	weekly_target_minutes INTEGER NOT NULL, 
	status VARCHAR(16) NOT NULL, 
	notes TEXT, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_study_subject_name UNIQUE (user_id, name), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_study_subjects_created_at ON study_subjects (created_at);
CREATE INDEX ix_study_subjects_user_id ON study_subjects (user_id);

CREATE TABLE tasks (
	business_id UUID NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	description TEXT, 
	objective_id UUID, 
	department_key VARCHAR(16), 
	agent_id UUID, 
	requested_by VARCHAR(64) NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	priority VARCHAR(4) NOT NULL, 
	depends_on JSONB NOT NULL, 
	payload JSONB NOT NULL, 
	result JSONB, 
	review_notes TEXT, 
	progress INTEGER NOT NULL, 
	cost_estimate_qar NUMERIC(14, 4) NOT NULL, 
	cost_actual_qar NUMERIC(14, 4) NOT NULL, 
	workflow_run_id UUID, 
	approval_id UUID, 
	attempts INTEGER NOT NULL, 
	error TEXT, 
	started_at TIMESTAMP WITH TIME ZONE, 
	finished_at TIMESTAMP WITH TIME ZONE, 
	due_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_task_status CHECK (status in ('queued','running','review','awaiting_approval','completed','failed','paused','cancelled','blocked')), 
	CONSTRAINT ck_task_priority CHECK (priority in ('p0','p1','p2','p3')), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(objective_id) REFERENCES objectives (id) ON DELETE SET NULL, 
	FOREIGN KEY(agent_id) REFERENCES agents (id) ON DELETE SET NULL
);

CREATE INDEX ix_task_board ON tasks (business_id, status, priority);
CREATE INDEX ix_tasks_status ON tasks (status);
CREATE INDEX ix_tasks_department_key ON tasks (department_key);
CREATE INDEX ix_tasks_agent_id ON tasks (agent_id);
CREATE INDEX ix_tasks_created_at ON tasks (created_at);
CREATE INDEX ix_tasks_workflow_run_id ON tasks (workflow_run_id);
CREATE INDEX ix_tasks_business_id ON tasks (business_id);

CREATE TABLE workflow_runs (
	business_id UUID NOT NULL, 
	workflow_id UUID NOT NULL, 
	status VARCHAR(24) NOT NULL, 
	trigger VARCHAR(16) NOT NULL, 
	triggered_by VARCHAR(320), 
	state JSONB NOT NULL, 
	node_log JSONB NOT NULL, 
	cost_qar NUMERIC(14, 4) NOT NULL, 
	error TEXT, 
	finished_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(workflow_id) REFERENCES workflows (id) ON DELETE CASCADE
);

CREATE INDEX ix_workflow_runs_business_id ON workflow_runs (business_id);
CREATE INDEX ix_workflow_runs_workflow_id ON workflow_runs (workflow_id);
CREATE INDEX ix_workflow_runs_status ON workflow_runs (status);
CREATE INDEX ix_workflow_runs_created_at ON workflow_runs (created_at);

CREATE TABLE agent_runs (
	business_id UUID NOT NULL, 
	agent_id UUID NOT NULL, 
	task_id UUID, 
	status VARCHAR(24) NOT NULL, 
	attempt INTEGER NOT NULL, 
	provider VARCHAR(32), 
	model VARCHAR(80), 
	input JSONB NOT NULL, 
	output JSONB, 
	tool_calls JSONB NOT NULL, 
	retrieved JSONB NOT NULL, 
	tokens_in INTEGER NOT NULL, 
	tokens_out INTEGER NOT NULL, 
	cost_qar NUMERIC(14, 4) NOT NULL, 
	latency_ms INTEGER NOT NULL, 
	error TEXT, 
	finished_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(agent_id) REFERENCES agents (id) ON DELETE CASCADE, 
	FOREIGN KEY(task_id) REFERENCES tasks (id) ON DELETE CASCADE
);

CREATE INDEX ix_agent_runs_agent_id ON agent_runs (agent_id);
CREATE INDEX ix_agent_runs_task_id ON agent_runs (task_id);
CREATE INDEX ix_agent_runs_created_at ON agent_runs (created_at);
CREATE INDEX ix_agent_runs_business_id ON agent_runs (business_id);

CREATE TABLE approvals (
	business_id UUID NOT NULL, 
	kind VARCHAR(32) NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	summary TEXT NOT NULL, 
	rationale TEXT, 
	risk VARCHAR(16) NOT NULL, 
	estimated_cost_qar NUMERIC(14, 4) NOT NULL, 
	reversible BOOLEAN NOT NULL, 
	payload JSONB NOT NULL, 
	requested_by VARCHAR(64) NOT NULL, 
	task_id UUID, 
	status VARCHAR(16) NOT NULL, 
	decided_by VARCHAR(320), 
	decided_at TIMESTAMP WITH TIME ZONE, 
	decision_note TEXT, 
	expires_at TIMESTAMP WITH TIME ZONE, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_approval_status CHECK (status in ('pending','approved','rejected','expired','cancelled')), 
	CONSTRAINT ck_approval_risk CHECK (risk in ('low','medium','high','critical')), 
	FOREIGN KEY(business_id) REFERENCES businesses (id) ON DELETE CASCADE, 
	FOREIGN KEY(task_id) REFERENCES tasks (id) ON DELETE SET NULL
);

CREATE INDEX ix_approvals_kind ON approvals (kind);
CREATE INDEX ix_approvals_business_id ON approvals (business_id);
CREATE INDEX ix_approvals_created_at ON approvals (created_at);
CREATE INDEX ix_approvals_status ON approvals (status);
CREATE INDEX ix_approvals_task_id ON approvals (task_id);

CREATE TABLE personal_expenses (
	user_id UUID NOT NULL, 
	occurred_on DATE NOT NULL, 
	amount_qar NUMERIC(14, 2) NOT NULL, 
	category VARCHAR(32) NOT NULL, 
	note VARCHAR(300), 
	method VARCHAR(32), 
	commitment_id UUID, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
	FOREIGN KEY(commitment_id) REFERENCES recurring_commitments (id) ON DELETE SET NULL
);

CREATE INDEX ix_personal_expenses_occurred_on ON personal_expenses (occurred_on);
CREATE INDEX ix_personal_expenses_created_at ON personal_expenses (created_at);
CREATE INDEX ix_personal_expenses_user_id ON personal_expenses (user_id);
CREATE INDEX ix_personal_expenses_category ON personal_expenses (category);

CREATE TABLE personal_tasks (
	user_id UUID NOT NULL, 
	title VARCHAR(300) NOT NULL, 
	notes TEXT, 
	area VARCHAR(16) NOT NULL, 
	status VARCHAR(16) NOT NULL, 
	priority VARCHAR(4) NOT NULL, 
	energy VARCHAR(8) NOT NULL, 
	estimate_minutes INTEGER NOT NULL, 
	actual_minutes INTEGER, 
	due_at TIMESTAMP WITH TIME ZONE, 
	fixed_start TIMESTAMP WITH TIME ZONE, 
	scheduled_on DATE, 
	parent_id UUID, 
	goal_id UUID, 
	subject_id UUID, 
	recurrence VARCHAR(24), 
	source VARCHAR(24) NOT NULL, 
	origin_agent VARCHAR(64), 
	blocked_reason TEXT, 
	done_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_personal_task_status CHECK (status in ('inbox','todo','doing','blocked','done','dropped')), 
	CONSTRAINT ck_personal_task_area CHECK (area in ('life','study','business','money','admin','health')), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
	FOREIGN KEY(parent_id) REFERENCES personal_tasks (id) ON DELETE CASCADE, 
	FOREIGN KEY(goal_id) REFERENCES personal_goals (id) ON DELETE SET NULL, 
	FOREIGN KEY(subject_id) REFERENCES study_subjects (id) ON DELETE SET NULL
);

CREATE INDEX ix_personal_tasks_scheduled_on ON personal_tasks (scheduled_on);
CREATE INDEX ix_personal_tasks_user_id ON personal_tasks (user_id);
CREATE INDEX ix_personal_task_open ON personal_tasks (user_id, status, due_at);
CREATE INDEX ix_personal_tasks_created_at ON personal_tasks (created_at);
CREATE INDEX ix_personal_tasks_area ON personal_tasks (area);
CREATE INDEX ix_personal_tasks_due_at ON personal_tasks (due_at);
CREATE INDEX ix_personal_tasks_parent_id ON personal_tasks (parent_id);
CREATE INDEX ix_personal_tasks_status ON personal_tasks (status);

CREATE TABLE study_topics (
	user_id UUID NOT NULL, 
	subject_id UUID NOT NULL, 
	name VARCHAR(300) NOT NULL, 
	notes TEXT, 
	confidence INTEGER NOT NULL, 
	ease NUMERIC(4, 2) NOT NULL, 
	interval_days INTEGER NOT NULL, 
	reps INTEGER NOT NULL, 
	lapses INTEGER NOT NULL, 
	last_reviewed_at TIMESTAMP WITH TIME ZONE, 
	next_review_on DATE, 
	status VARCHAR(16) NOT NULL, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT ck_study_topic_confidence CHECK (confidence between 0 and 5), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
	FOREIGN KEY(subject_id) REFERENCES study_subjects (id) ON DELETE CASCADE
);

CREATE INDEX ix_study_topics_created_at ON study_topics (created_at);
CREATE INDEX ix_study_topics_next_review_on ON study_topics (next_review_on);
CREATE INDEX ix_study_topics_subject_id ON study_topics (subject_id);
CREATE INDEX ix_study_topics_user_id ON study_topics (user_id);

CREATE TABLE study_sessions (
	user_id UUID NOT NULL, 
	subject_id UUID, 
	topic_id UUID, 
	studied_on DATE NOT NULL, 
	minutes INTEGER NOT NULL, 
	recall VARCHAR(8), 
	score_pct NUMERIC(5, 2), 
	note TEXT, 
	id UUID NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
	FOREIGN KEY(subject_id) REFERENCES study_subjects (id) ON DELETE CASCADE, 
	FOREIGN KEY(topic_id) REFERENCES study_topics (id) ON DELETE SET NULL
);

CREATE INDEX ix_study_sessions_subject_id ON study_sessions (subject_id);
CREATE INDEX ix_study_sessions_topic_id ON study_sessions (topic_id);
CREATE INDEX ix_study_sessions_created_at ON study_sessions (created_at);
CREATE INDEX ix_study_sessions_studied_on ON study_sessions (studied_on);
CREATE INDEX ix_study_sessions_user_id ON study_sessions (user_id);
