"""Database engine + session plumbing."""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from .config import get_settings
from .models import Base

_settings = get_settings()

engine = create_engine(
    _settings.database_url,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
    echo=False,
    future=True,
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    """FastAPI dependency."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def session_scope() -> Iterator[Session]:
    """Transactional scope for background work."""
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def has_pgvector() -> bool:
    with engine.connect() as c:
        row = c.execute(
            text("select count(*) from pg_extension where extname = 'vector'")
        ).scalar()
    return bool(row)


def init_schema() -> None:
    """Create any missing tables. Idempotent; safe at every boot."""
    Base.metadata.create_all(engine)


def db_health() -> dict:
    try:
        with engine.connect() as c:
            c.execute(text("select 1"))
        return {"ok": True, "pgvector": has_pgvector()}
    except Exception as exc:  # pragma: no cover - surfaced in /health
        return {"ok": False, "error": str(exc)[:300]}


def recover_stale_runs(max_age_minutes: int = 30) -> dict:
    """Requeue work orphaned by a crashed or restarted worker.

    A task left in ``running``, or an agent left in ``working``, means the
    process died mid-run. Without this, that task is stuck forever and the
    agent looks permanently busy. Called at application startup.
    """
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import select

    from .models import Agent, AgentRun, Task, WorkflowRun

    cutoff = datetime.now(timezone.utc) - timedelta(minutes=max_age_minutes)
    out = {"tasks_requeued": 0, "agents_reset": 0, "runs_failed": 0, "workflow_runs_failed": 0}
    with session_scope() as db:
        for t in db.scalars(select(Task).where(Task.status == "running")).all():
            started = t.started_at or t.created_at
            if started and started < cutoff:
                t.status = "queued"
                t.error = "requeued: the worker running this task stopped unexpectedly"
                out["tasks_requeued"] += 1
        for a in db.scalars(select(Agent).where(Agent.status == "working")).all():
            if a.last_run_at is None or a.last_run_at < cutoff:
                a.status = "idle"
                a.current_task_id = None
                out["agents_reset"] += 1
        for r in db.scalars(select(AgentRun).where(AgentRun.status == "running")).all():
            if r.created_at < cutoff:
                r.status = "failed"
                r.error = "worker stopped before this run finished"
                r.finished_at = datetime.now(timezone.utc)
                out["runs_failed"] += 1
        for w in db.scalars(select(WorkflowRun).where(WorkflowRun.status == "running")).all():
            if w.created_at < cutoff:
                w.status = "failed"
                w.error = "worker stopped before this workflow finished"
                w.finished_at = datetime.now(timezone.utc)
                out["workflow_runs_failed"] += 1
    return out
