"""SQLAlchemy models — the single source of truth for the schema.

``scripts/gen_migration.py`` renders ``migrations/001_init.sql`` straight from
this metadata, so the checked-in migration can never drift from the ORM.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> uuid.UUID:
    return uuid.uuid4()


class Base(DeclarativeBase):
    pass


class PKMixin:
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=_uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )


class TenantMixin:
    @staticmethod
    def _biz() -> Any:
        return mapped_column(
            UUID(as_uuid=True), ForeignKey("businesses.id", ondelete="CASCADE"),
            nullable=False, index=True,
        )


# --------------------------------------------------------------------------
# Tenant + people
# --------------------------------------------------------------------------
class Business(Base, PKMixin):
    """A business the OS operates. The OS is multi-tenant from day one."""

    __tablename__ = "businesses"

    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    name_ar: Mapped[str | None] = mapped_column(String(200))
    industry: Mapped[str] = mapped_column(String(120), default="retail")
    market: Mapped[str] = mapped_column(String(120), default="Qatar")
    currency: Mapped[str] = mapped_column(String(8), default="QAR")
    locales: Mapped[list] = mapped_column(JSONB, default=lambda: ["en", "ar"])
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Qatar")
    brand: Mapped[dict] = mapped_column(JSONB, default=dict)
    profile: Mapped[dict] = mapped_column(JSONB, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class User(Base, PKMixin):
    __tablename__ = "users"

    business_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("businesses.id", ondelete="CASCADE"), index=True
    )
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str | None] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(32), default="viewer")
    locale: Mapped[str] = mapped_column(String(8), default="en")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("role in ('owner','admin','operator','analyst','viewer')", name="ck_user_role"),
    )


# --------------------------------------------------------------------------
# Organisation: departments + agents
# --------------------------------------------------------------------------
class Department(Base, PKMixin):
    __tablename__ = "departments"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    key: Mapped[str] = mapped_column(String(16), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    name_ar: Mapped[str | None] = mapped_column(String(120))
    mandate: Mapped[str | None] = mapped_column(Text)
    mandate_ar: Mapped[str | None] = mapped_column(Text)
    colour: Mapped[str] = mapped_column(String(16), default="#6366f1")
    sort_order: Mapped[int] = mapped_column(Integer, default=0)

    __table_args__ = (UniqueConstraint("business_id", "key", name="uq_department_key"),)


class Agent(Base, PKMixin):
    __tablename__ = "agents"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    slug: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    name_ar: Mapped[str | None] = mapped_column(String(160))
    department_key: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    role_title: Mapped[str] = mapped_column(String(200), default="")
    seniority: Mapped[str] = mapped_column(String(16), default="specialist")  # chief|lead|specialist
    reports_to: Mapped[str | None] = mapped_column(String(64))
    system_prompt: Mapped[str] = mapped_column(Text, default="")
    responsibilities: Mapped[list] = mapped_column(JSONB, default=list)
    tools: Mapped[list] = mapped_column(JSONB, default=list)
    permissions: Mapped[list] = mapped_column(JSONB, default=list)
    memory_scopes: Mapped[list] = mapped_column(JSONB, default=list)
    input_schema: Mapped[dict] = mapped_column(JSONB, default=dict)
    output_schema: Mapped[dict] = mapped_column(JSONB, default=dict)
    kpis: Mapped[list] = mapped_column(JSONB, default=list)
    escalation: Mapped[dict] = mapped_column(JSONB, default=dict)
    model_pref: Mapped[str | None] = mapped_column(String(64))
    max_retries: Mapped[int] = mapped_column(Integer, default=2)
    temperature: Mapped[float] = mapped_column(Numeric(3, 2), default=0.30)
    status: Mapped[str] = mapped_column(String(24), default="idle", index=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    current_task_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    runs_total: Mapped[int] = mapped_column(Integer, default=0)
    runs_failed: Mapped[int] = mapped_column(Integer, default=0)
    tokens_total: Mapped[int] = mapped_column(Integer, default=0)
    cost_total_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("business_id", "slug", name="uq_agent_slug"),
        CheckConstraint(
            "status in ('idle','working','reviewing','awaiting_approval','completed','failed','paused','disabled')",
            name="ck_agent_status",
        ),
    )


# --------------------------------------------------------------------------
# Work: objectives -> tasks -> agent runs
# --------------------------------------------------------------------------
class Objective(Base, PKMixin):
    __tablename__ = "objectives"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    metric_key: Mapped[str | None] = mapped_column(String(64))
    baseline_value: Mapped[float | None] = mapped_column(Numeric(18, 4))
    target_value: Mapped[float | None] = mapped_column(Numeric(18, 4))
    unit: Mapped[str | None] = mapped_column(String(32))
    horizon: Mapped[str] = mapped_column(String(24), default="quarter")
    owner_department: Mapped[str | None] = mapped_column(String(16))
    priority: Mapped[str] = mapped_column(String(4), default="p2")
    status: Mapped[str] = mapped_column(String(24), default="active")


class Task(Base, PKMixin):
    __tablename__ = "tasks"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    objective_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("objectives.id", ondelete="SET NULL")
    )
    department_key: Mapped[str | None] = mapped_column(String(16), index=True)
    agent_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agents.id", ondelete="SET NULL"), index=True
    )
    requested_by: Mapped[str] = mapped_column(String(64), default="owner")  # agent slug | owner | system
    status: Mapped[str] = mapped_column(String(24), default="queued", index=True)
    priority: Mapped[str] = mapped_column(String(4), default="p2")
    depends_on: Mapped[list] = mapped_column(JSONB, default=list)
    payload: Mapped[dict] = mapped_column(JSONB, default=dict)
    result: Mapped[dict | None] = mapped_column(JSONB)
    review_notes: Mapped[str | None] = mapped_column(Text)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    cost_estimate_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    cost_actual_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    workflow_run_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    approval_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    __table_args__ = (
        CheckConstraint(
            "status in ('queued','running','review','awaiting_approval','completed','failed','paused','cancelled','blocked')",
            name="ck_task_status",
        ),
        CheckConstraint("priority in ('p0','p1','p2','p3')", name="ck_task_priority"),
        Index("ix_task_board", "business_id", "status", "priority"),
    )


class AgentRun(Base, PKMixin):
    __tablename__ = "agent_runs"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    agent_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tasks.id", ondelete="CASCADE"), index=True
    )
    status: Mapped[str] = mapped_column(String(24), default="running")
    attempt: Mapped[int] = mapped_column(Integer, default=1)
    provider: Mapped[str | None] = mapped_column(String(32))
    model: Mapped[str | None] = mapped_column(String(80))
    input: Mapped[dict] = mapped_column(JSONB, default=dict)
    output: Mapped[dict | None] = mapped_column(JSONB)
    tool_calls: Mapped[list] = mapped_column(JSONB, default=list)
    retrieved: Mapped[list] = mapped_column(JSONB, default=list)
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    cost_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ActivityEvent(Base, PKMixin):
    """Append-only feed powering the live activity panel."""

    __tablename__ = "activity_events"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    event_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    level: Mapped[str] = mapped_column(String(16), default="info")
    agent_slug: Mapped[str | None] = mapped_column(String(64), index=True)
    department_key: Mapped[str | None] = mapped_column(String(16))
    task_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    message_ar: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict] = mapped_column(JSONB, default=dict)


# --------------------------------------------------------------------------
# Control: approvals, budget, audit
# --------------------------------------------------------------------------
class Approval(Base, PKMixin):
    __tablename__ = "approvals"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    kind: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    summary: Mapped[str] = mapped_column(Text, default="")
    rationale: Mapped[str | None] = mapped_column(Text)
    risk: Mapped[str] = mapped_column(String(16), default="medium")
    estimated_cost_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    reversible: Mapped[bool] = mapped_column(Boolean, default=True)
    payload: Mapped[dict] = mapped_column(JSONB, default=dict)
    requested_by: Mapped[str] = mapped_column(String(64), default="system")
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tasks.id", ondelete="SET NULL"), index=True
    )
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    decided_by: Mapped[str | None] = mapped_column(String(320))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(
            "status in ('pending','approved','rejected','expired','cancelled')", name="ck_approval_status"
        ),
        CheckConstraint("risk in ('low','medium','high','critical')", name="ck_approval_risk"),
    )


class Budget(Base, PKMixin):
    __tablename__ = "budgets"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    scope: Mapped[str] = mapped_column(String(16), nullable=False)  # daily | monthly
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    limit_qar: Mapped[float] = mapped_column(Numeric(14, 4), nullable=False)
    spent_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    hard_stop: Mapped[bool] = mapped_column(Boolean, default=True)
    paused: Mapped[bool] = mapped_column(Boolean, default=False)

    __table_args__ = (
        UniqueConstraint("business_id", "scope", "period_start", name="uq_budget_period"),
    )


class SpendLedger(Base, PKMixin):
    __tablename__ = "spend_ledger"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    kind: Mapped[str] = mapped_column(String(24), nullable=False)  # llm|image|video|ads|subscription|other
    provider: Mapped[str | None] = mapped_column(String(32))
    model: Mapped[str | None] = mapped_column(String(80))
    amount_qar: Mapped[float] = mapped_column(Numeric(14, 6), nullable=False)
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    agent_slug: Mapped[str | None] = mapped_column(String(64), index=True)
    task_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    approval_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    note: Mapped[str | None] = mapped_column(Text)
    estimated: Mapped[bool] = mapped_column(Boolean, default=False)


class AuditLog(Base, PKMixin):
    __tablename__ = "audit_log"

    business_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    actor_type: Mapped[str] = mapped_column(String(16), default="system")  # user|agent|system
    actor_id: Mapped[str | None] = mapped_column(String(320))
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity: Mapped[str | None] = mapped_column(String(64))
    entity_id: Mapped[str | None] = mapped_column(String(64))
    before: Mapped[dict | None] = mapped_column(JSONB)
    after: Mapped[dict | None] = mapped_column(JSONB)
    ip: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(300))


# --------------------------------------------------------------------------
# Memory
# --------------------------------------------------------------------------
class MemoryDoc(Base, PKMixin):
    __tablename__ = "memory_docs"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    kind: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    locale: Mapped[str] = mapped_column(String(8), default="en")
    source: Mapped[str] = mapped_column(String(64), default="owner")
    source_url: Mapped[str | None] = mapped_column(Text)
    confidence: Mapped[float] = mapped_column(Numeric(4, 3), default=1.0)
    access_level: Mapped[str] = mapped_column(String(16), default="internal")
    data_quality: Mapped[str] = mapped_column(String(16), default="actual")
    tags: Mapped[list] = mapped_column(JSONB, default=list)
    meta: Mapped[dict] = mapped_column(JSONB, default=dict)
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    chunks: Mapped[list["MemoryChunk"]] = relationship(
        back_populates="doc", cascade="all, delete-orphan"
    )


class MemoryChunk(Base, PKMixin):
    __tablename__ = "memory_chunks"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    doc_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("memory_docs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    ord: Mapped[int] = mapped_column(Integer, default=0)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    tokens: Mapped[int] = mapped_column(Integer, default=0)
    embedding_model: Mapped[str] = mapped_column(String(64), default="hash-512")
    # JSONB float array. A pgvector column is used instead when the extension
    # is available — see memory/vectors.py.
    embedding: Mapped[list] = mapped_column(JSONB, default=list)

    doc: Mapped[MemoryDoc] = relationship(back_populates="chunks")


# --------------------------------------------------------------------------
# Business data
# --------------------------------------------------------------------------
class Metric(Base, PKMixin):
    __tablename__ = "metrics"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    metric_key: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    grain: Mapped[str] = mapped_column(String(16), default="day")
    value: Mapped[float | None] = mapped_column(Numeric(18, 4))
    unit: Mapped[str] = mapped_column(String(24), default="QAR")
    # The honesty flag the whole UI keys off.
    data_quality: Mapped[str] = mapped_column(String(16), default="actual")
    source: Mapped[str] = mapped_column(String(64), default="manual")
    note: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        UniqueConstraint("business_id", "metric_key", "period_start", "grain", name="uq_metric_point"),
        CheckConstraint(
            "data_quality in ('actual','estimate','target','unavailable','seed_sample')",
            name="ck_metric_quality",
        ),
    )


class Product(Base, PKMixin):
    __tablename__ = "products"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    sku: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(240), nullable=False)
    name_ar: Mapped[str | None] = mapped_column(String(240))
    category: Mapped[str | None] = mapped_column(String(120))
    brand: Mapped[str | None] = mapped_column(String(120))
    cost_qar: Mapped[float | None] = mapped_column(Numeric(12, 2))
    price_qar: Mapped[float | None] = mapped_column(Numeric(12, 2))
    stock_on_hand: Mapped[int] = mapped_column(Integer, default=0)
    reorder_point: Mapped[int] = mapped_column(Integer, default=0)
    units_sold_30d: Mapped[int] = mapped_column(Integer, default=0)
    attributes: Mapped[dict] = mapped_column(JSONB, default=dict)
    data_quality: Mapped[str] = mapped_column(String(16), default="actual")
    active: Mapped[bool] = mapped_column(Boolean, default=True)

    __table_args__ = (UniqueConstraint("business_id", "sku", name="uq_product_sku"),)


class Competitor(Base, PKMixin):
    __tablename__ = "competitors"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    website: Mapped[str | None] = mapped_column(Text)
    market: Mapped[str] = mapped_column(String(120), default="Qatar")
    tier: Mapped[str] = mapped_column(String(16), default="direct")
    notes: Mapped[str | None] = mapped_column(Text)
    is_self: Mapped[bool] = mapped_column(Boolean, default=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True)

    __table_args__ = (UniqueConstraint("business_id", "name", name="uq_competitor_name"),)


class CompetitorObservation(Base, PKMixin):
    """One evidenced fact about one competitor on one dimension.

    ``evidence_url`` / ``evidence_note`` are mandatory in practice: the
    scoring engine ignores observations with no evidence, which is how the
    'never fabricate competitor data' rule is enforced mechanically.
    """

    __tablename__ = "competitor_observations"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    competitor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("competitors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    dimension: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    observation: Mapped[str] = mapped_column(Text, nullable=False)
    rating: Mapped[float | None] = mapped_column(Numeric(5, 2))
    evidence_url: Mapped[str | None] = mapped_column(Text)
    evidence_note: Mapped[str | None] = mapped_column(Text)
    evidence_kind: Mapped[str] = mapped_column(String(24), default="owner_input")
    confidence: Mapped[float] = mapped_column(Numeric(4, 3), default=0.5)
    collected_by: Mapped[str] = mapped_column(String(64), default="owner")
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    superseded: Mapped[bool] = mapped_column(Boolean, default=False)


class CompetitorScore(Base, PKMixin):
    __tablename__ = "competitor_scores"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    competitor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("competitors.id", ondelete="CASCADE"), index=True
    )
    total: Mapped[float] = mapped_column(Numeric(6, 2), default=0)
    coverage: Mapped[float] = mapped_column(Numeric(5, 2), default=0)
    scorecard: Mapped[dict] = mapped_column(JSONB, default=dict)
    method_version: Mapped[str] = mapped_column(String(16), default="v1")
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Weakness(Base, PKMixin):
    __tablename__ = "weaknesses"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    dimension: Mapped[str | None] = mapped_column(String(48))
    description: Mapped[str] = mapped_column(Text, default="")
    evidence: Mapped[list] = mapped_column(JSONB, default=list)
    competitor_comparison: Mapped[str | None] = mapped_column(Text)
    business_impact: Mapped[str | None] = mapped_column(Text)
    impact_score: Mapped[float] = mapped_column(Numeric(5, 2), default=0)
    effort_score: Mapped[float] = mapped_column(Numeric(5, 2), default=0)
    recommended_solution: Mapped[str | None] = mapped_column(Text)
    implementation_cost_qar: Mapped[float | None] = mapped_column(Numeric(14, 2))
    owner_agent_slug: Mapped[str | None] = mapped_column(String(64))
    priority: Mapped[str] = mapped_column(String(4), default="p2")
    expected_outcome: Mapped[str | None] = mapped_column(Text)
    verification_method: Mapped[str | None] = mapped_column(Text)
    verification_metric: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(24), default="identified", index=True)
    task_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    __table_args__ = (
        CheckConstraint(
            "status in ('identified','approved','rejected','in_progress','implemented','measured','verified','failed')",
            name="ck_weakness_status",
        ),
    )


class Experiment(Base, PKMixin):
    """Closes the learning loop: what we tried, and whether it worked."""

    __tablename__ = "experiments"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    weakness_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("weaknesses.id", ondelete="SET NULL"), index=True
    )
    hypothesis: Mapped[str] = mapped_column(Text, nullable=False)
    action_taken: Mapped[str] = mapped_column(Text, default="")
    metric_key: Mapped[str | None] = mapped_column(String(64))
    baseline: Mapped[dict] = mapped_column(JSONB, default=dict)
    result: Mapped[dict] = mapped_column(JSONB, default=dict)
    verdict: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    learning: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(
            "verdict in ('pending','success','failure','inconclusive')", name="ck_experiment_verdict"
        ),
    )


# --------------------------------------------------------------------------
# Marketing
# --------------------------------------------------------------------------
class Campaign(Base, PKMixin):
    __tablename__ = "campaigns"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    name: Mapped[str] = mapped_column(String(240), nullable=False)
    objective: Mapped[str | None] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(String(48), default="instagram")
    locale: Mapped[str] = mapped_column(String(8), default="both")
    start_date: Mapped[datetime | None] = mapped_column(Date)
    end_date: Mapped[datetime | None] = mapped_column(Date)
    budget_qar: Mapped[float] = mapped_column(Numeric(14, 2), default=0)
    spent_qar: Mapped[float] = mapped_column(Numeric(14, 2), default=0)
    status: Mapped[str] = mapped_column(String(24), default="draft", index=True)
    kpis: Mapped[dict] = mapped_column(JSONB, default=dict)
    performance: Mapped[dict] = mapped_column(JSONB, default=dict)
    brief: Mapped[dict] = mapped_column(JSONB, default=dict)


class ContentAsset(Base, PKMixin):
    __tablename__ = "content_assets"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    campaign_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("campaigns.id", ondelete="SET NULL"), index=True
    )
    kind: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    locale: Mapped[str] = mapped_column(String(8), default="en")
    stage: Mapped[str] = mapped_column(String(24), default="research", index=True)
    status: Mapped[str] = mapped_column(String(24), default="in_progress")
    brief: Mapped[dict] = mapped_column(JSONB, default=dict)
    body: Mapped[str | None] = mapped_column(Text)
    prompt: Mapped[str | None] = mapped_column(Text)
    storyboard: Mapped[list] = mapped_column(JSONB, default=list)
    media_url: Mapped[str | None] = mapped_column(Text)
    provider: Mapped[str | None] = mapped_column(String(48))
    product_sku: Mapped[str | None] = mapped_column(String(64))
    qa: Mapped[dict] = mapped_column(JSONB, default=dict)
    brand_check: Mapped[dict] = mapped_column(JSONB, default=dict)
    approval_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    cost_estimate_qar: Mapped[float] = mapped_column(Numeric(12, 4), default=0)
    cost_actual_qar: Mapped[float] = mapped_column(Numeric(12, 4), default=0)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    performance: Mapped[dict] = mapped_column(JSONB, default=dict)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    __table_args__ = (
        CheckConstraint(
            "stage in ('research','strategy','script','storyboard','generation','qa',"
            "'brand_review','owner_approval','publishing','analysis','done')",
            name="ck_asset_stage",
        ),
    )


# --------------------------------------------------------------------------
# Automation + plumbing
# --------------------------------------------------------------------------
class Workflow(Base, PKMixin):
    __tablename__ = "workflows"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    key: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    cadence: Mapped[str] = mapped_column(String(16), default="manual")
    schedule_cron: Mapped[str | None] = mapped_column(String(64))
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    builtin: Mapped[bool] = mapped_column(Boolean, default=True)
    definition: Mapped[dict] = mapped_column(JSONB, default=dict)
    max_runs_per_day: Mapped[int] = mapped_column(Integer, default=2)
    runs_today: Mapped[int] = mapped_column(Integer, default=0)
    cost_cap_qar: Mapped[float] = mapped_column(Numeric(12, 2), default=10)
    retry_policy: Mapped[dict] = mapped_column(JSONB, default=dict)
    notify: Mapped[dict] = mapped_column(JSONB, default=dict)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (UniqueConstraint("business_id", "key", name="uq_workflow_key"),)


class WorkflowRun(Base, PKMixin):
    __tablename__ = "workflow_runs"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    workflow_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workflows.id", ondelete="CASCADE"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(String(24), default="running", index=True)
    trigger: Mapped[str] = mapped_column(String(16), default="manual")
    triggered_by: Mapped[str | None] = mapped_column(String(320))
    state: Mapped[dict] = mapped_column(JSONB, default=dict)
    node_log: Mapped[list] = mapped_column(JSONB, default=list)
    cost_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    error: Mapped[str | None] = mapped_column(Text)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Integration(Base, PKMixin):
    """Registry of external services. Secrets are NEVER stored here — only a
    reference to the environment variable that holds them."""

    __tablename__ = "integrations"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    provider: Mapped[str] = mapped_column(String(48), nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="ai")
    status: Mapped[str] = mapped_column(String(24), default="not_configured", index=True)
    required_env: Mapped[list] = mapped_column(JSONB, default=list)
    capabilities: Mapped[list] = mapped_column(JSONB, default=list)
    config: Mapped[dict] = mapped_column(JSONB, default=dict)
    docs_url: Mapped[str | None] = mapped_column(Text)
    cost_model: Mapped[str | None] = mapped_column(Text)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (UniqueConstraint("business_id", "provider", name="uq_integration_provider"),)


class Report(Base, PKMixin):
    __tablename__ = "reports"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    kind: Mapped[str] = mapped_column(String(16), default="daily", index=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    summary: Mapped[str] = mapped_column(Text, default="")
    body_md: Mapped[str] = mapped_column(Text, default="")
    body_md_ar: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict] = mapped_column(JSONB, default=dict)
    generated_by: Mapped[str] = mapped_column(String(64), default="ceo-brain")
    workflow_run_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))


class Setting(Base, PKMixin):
    __tablename__ = "settings"

    business_id: Mapped[uuid.UUID] = TenantMixin._biz()
    key: Mapped[str] = mapped_column(String(64), nullable=False)
    value: Mapped[dict] = mapped_column(JSONB, default=dict)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    __table_args__ = (UniqueConstraint("business_id", "key", name="uq_setting_key"),)



# ==========================================================================
# Personal workspace
#
# A second workspace that sits beside the company. Everything here is scoped
# to a **user**, not a business: this is one person's day, study, money and
# admin, and no agent of the company reads it. The one deliberate bridge is
# the business: the personal Business Manager reads the company's own health
# check and turns it into things the owner should actually do.
# ==========================================================================
class UserScopedMixin:
    @staticmethod
    def _user() -> Any:
        return mapped_column(
            UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False, index=True,
        )


class PersonalProfile(Base, PKMixin):
    """How this person's day actually works. The planner is useless without it."""

    __tablename__ = "personal_profiles"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    display_name: Mapped[str | None] = mapped_column(String(120))
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Qatar")
    locale: Mapped[str] = mapped_column(String(8), default="en")
    # Local clock, 24h. The planner never schedules outside these hours.
    day_start: Mapped[str] = mapped_column(String(5), default="08:00")
    day_end: Mapped[str] = mapped_column(String(5), default="22:00")
    deep_work_start: Mapped[str | None] = mapped_column(String(5), default="09:00")
    deep_work_end: Mapped[str | None] = mapped_column(String(5), default="12:00")
    focus_block_minutes: Mapped[int] = mapped_column(Integer, default=50)
    break_minutes: Mapped[int] = mapped_column(Integer, default=10)
    study_minutes_target: Mapped[int] = mapped_column(Integer, default=90)
    # 0 = Monday .. 6 = Sunday. Qatar's working week starts Sunday.
    rest_days: Mapped[list] = mapped_column(JSONB, default=lambda: [4])
    monthly_budget_qar: Mapped[float | None] = mapped_column(Numeric(14, 2))
    preferences: Mapped[dict] = mapped_column(JSONB, default=dict)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    __table_args__ = (UniqueConstraint("user_id", name="uq_personal_profile_user"),)


class PersonalAgent(Base, PKMixin):
    """One of the personal team. Data plus a prompt, executed on demand."""

    __tablename__ = "personal_agents"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    slug: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    name_ar: Mapped[str | None] = mapped_column(String(120))
    role_title: Mapped[str] = mapped_column(String(200), default="")
    area: Mapped[str] = mapped_column(String(16), default="life")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    status: Mapped[str] = mapped_column(String(24), default="idle")
    tools: Mapped[list] = mapped_column(JSONB, default=list)
    runs_total: Mapped[int] = mapped_column(Integer, default=0)
    runs_failed: Mapped[int] = mapped_column(Integer, default=0)
    cost_total_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("user_id", "slug", name="uq_personal_agent_slug"),
        CheckConstraint(
            "status in ('idle','working','reviewing','waiting_approval','completed',"
            "'failed','paused','disabled')",
            name="ck_personal_agent_status",
        ),
    )


class PersonalAgentRun(Base, PKMixin):
    __tablename__ = "personal_agent_runs"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    agent_slug: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    trigger: Mapped[str] = mapped_column(String(24), default="manual")
    status: Mapped[str] = mapped_column(String(24), default="running")
    provider: Mapped[str | None] = mapped_column(String(32))
    model: Mapped[str | None] = mapped_column(String(80))
    simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    input: Mapped[dict] = mapped_column(JSONB, default=dict)
    output: Mapped[dict | None] = mapped_column(JSONB)
    computed: Mapped[dict] = mapped_column(JSONB, default=dict)
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    cost_qar: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PersonalTask(Base, PKMixin):
    __tablename__ = "personal_tasks"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    area: Mapped[str] = mapped_column(String(16), default="life", index=True)
    # A task starts accepted: you wrote it down, so it is yours to do. "inbox"
    # is reserved for work something else proposed (an agent, the business
    # bridge), which waits for you before it can take a slot in your day.
    status: Mapped[str] = mapped_column(String(16), default="todo", index=True)
    priority: Mapped[str] = mapped_column(String(4), default="p2")
    energy: Mapped[str] = mapped_column(String(8), default="medium")
    estimate_minutes: Mapped[int] = mapped_column(Integer, default=30)
    actual_minutes: Mapped[int | None] = mapped_column(Integer)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    # A fixed commitment the planner must schedule around rather than move.
    fixed_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    scheduled_on: Mapped[datetime | None] = mapped_column(Date, index=True)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("personal_tasks.id", ondelete="CASCADE"), index=True
    )
    goal_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("personal_goals.id", ondelete="SET NULL")
    )
    subject_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("study_subjects.id", ondelete="SET NULL")
    )
    # daily | weekly:<0-6> | monthly:<1-28> | None
    recurrence: Mapped[str | None] = mapped_column(String(24))
    source: Mapped[str] = mapped_column(String(24), default="owner")
    origin_agent: Mapped[str | None] = mapped_column(String(64))
    blocked_reason: Mapped[str | None] = mapped_column(Text)
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    __table_args__ = (
        CheckConstraint(
            "status in ('inbox','todo','doing','blocked','done','dropped')",
            name="ck_personal_task_status",
        ),
        CheckConstraint(
            "area in ('life','study','business','money','admin','health')",
            name="ck_personal_task_area",
        ),
        Index("ix_personal_task_open", "user_id", "status", "due_at"),
    )


class PersonalGoal(Base, PKMixin):
    __tablename__ = "personal_goals"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    why: Mapped[str | None] = mapped_column(Text)
    area: Mapped[str] = mapped_column(String(16), default="life")
    horizon: Mapped[str] = mapped_column(String(16), default="month")
    target_date: Mapped[datetime | None] = mapped_column(Date)
    measure: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(16), default="active", index=True)
    progress_note: Mapped[str | None] = mapped_column(Text)


class StudySubject(Base, PKMixin):
    __tablename__ = "study_subjects"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    name_ar: Mapped[str | None] = mapped_column(String(160))
    code: Mapped[str | None] = mapped_column(String(32))
    exam_date: Mapped[datetime | None] = mapped_column(Date)
    weekly_target_minutes: Mapped[int] = mapped_column(Integer, default=180)
    status: Mapped[str] = mapped_column(String(16), default="active")
    notes: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (UniqueConstraint("user_id", "name", name="uq_study_subject_name"),)


class StudyTopic(Base, PKMixin):
    """One reviewable piece of a subject, with its spaced-repetition state.

    Intervals are computed by an SM-2 style rule in Python — deterministic,
    free, and identical with or without an AI provider.
    """

    __tablename__ = "study_topics"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    subject_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("study_subjects.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    confidence: Mapped[int] = mapped_column(Integer, default=0)      # 0-5, self-rated
    ease: Mapped[float] = mapped_column(Numeric(4, 2), default=2.5)  # SM-2 ease factor
    interval_days: Mapped[int] = mapped_column(Integer, default=0)
    reps: Mapped[int] = mapped_column(Integer, default=0)
    lapses: Mapped[int] = mapped_column(Integer, default=0)
    last_reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_review_on: Mapped[datetime | None] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(16), default="learning")

    __table_args__ = (
        CheckConstraint("confidence between 0 and 5", name="ck_study_topic_confidence"),
    )


class StudySession(Base, PKMixin):
    __tablename__ = "study_sessions"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    subject_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("study_subjects.id", ondelete="CASCADE"), index=True
    )
    topic_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("study_topics.id", ondelete="SET NULL"), index=True
    )
    studied_on: Mapped[datetime] = mapped_column(Date, nullable=False, index=True)
    minutes: Mapped[int] = mapped_column(Integer, default=0)
    recall: Mapped[str | None] = mapped_column(String(8))   # again | hard | good | easy
    score_pct: Mapped[float | None] = mapped_column(Numeric(5, 2))
    note: Mapped[str | None] = mapped_column(Text)


class PersonalExpense(Base, PKMixin):
    __tablename__ = "personal_expenses"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    occurred_on: Mapped[datetime] = mapped_column(Date, nullable=False, index=True)
    amount_qar: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="other", index=True)
    note: Mapped[str | None] = mapped_column(String(300))
    method: Mapped[str | None] = mapped_column(String(32))
    commitment_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recurring_commitments.id", ondelete="SET NULL")
    )


class RecurringCommitment(Base, PKMixin):
    """A bill, rent, subscription or standing payment — the things that are
    only a problem when they are forgotten."""

    __tablename__ = "recurring_commitments"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    amount_qar: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    cadence: Mapped[str] = mapped_column(String(16), default="monthly")
    category: Mapped[str] = mapped_column(String(32), default="bills")
    next_due_on: Mapped[datetime] = mapped_column(Date, nullable=False, index=True)
    auto_pay: Mapped[bool] = mapped_column(Boolean, default=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    note: Mapped[str | None] = mapped_column(String(300))

    __table_args__ = (
        CheckConstraint(
            "cadence in ('weekly','monthly','quarterly','yearly')",
            name="ck_commitment_cadence",
        ),
    )


class DailyPlan(Base, PKMixin):
    """One computed day. Blocks are produced by the scheduler in
    ``app.personal.planner`` — arithmetic, not a language model."""

    __tablename__ = "daily_plans"

    user_id: Mapped[uuid.UUID] = UserScopedMixin._user()
    plan_date: Mapped[datetime] = mapped_column(Date, nullable=False, index=True)
    blocks: Mapped[list] = mapped_column(JSONB, default=list)
    unscheduled: Mapped[list] = mapped_column(JSONB, default=list)
    stats: Mapped[dict] = mapped_column(JSONB, default=dict)
    narrative: Mapped[str | None] = mapped_column(Text)
    narrative_simulated: Mapped[bool] = mapped_column(Boolean, default=True)
    review: Mapped[dict | None] = mapped_column(JSONB)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (UniqueConstraint("user_id", "plan_date", name="uq_daily_plan_date"),)


ALL_TABLES = [m.__tablename__ for m in Base.__subclasses__()]
