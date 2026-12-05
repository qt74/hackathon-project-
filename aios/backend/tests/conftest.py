"""Test fixtures.

Tests run against a separate database (``aios_test`` by default) so a test run
can never touch the working business. The schema is created once per session
and every test gets a clean business.
"""
from __future__ import annotations

import os
import sys

os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://aios:aios@127.0.0.1:5432/aios_test"
)
os.environ.setdefault("JWT_SECRET", "test-secret-that-is-long-enough-for-the-tests-xx")
os.environ.setdefault("ENV", "dev")
os.environ.setdefault("ALLOW_BOOTSTRAP_OWNER", "true")
os.environ.setdefault("DAILY_SPEND_LIMIT_QAR", "50")
os.environ.setdefault("MONTHLY_SPEND_LIMIT_QAR", "750")
# Make sure no real provider is reachable from the test suite.
for k in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "HIGGSFIELD_API_KEY"):
    os.environ.pop(k, None)

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import asyncio  # noqa: E402

import pytest  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import SessionLocal, engine, init_schema  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _schema():
    init_schema()
    yield


@pytest.fixture()
def db():
    s = SessionLocal()
    try:
        yield s
    finally:
        s.rollback()
        s.close()


def _truncate():
    tables = ", ".join(f'"{t.name}"' for t in reversed(Base.metadata.sorted_tables))
    with engine.begin() as c:
        # Fail fast instead of blocking the suite if a session still holds locks.
        c.execute(text("SET LOCAL lock_timeout = '10s'"))
        c.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))


@pytest.fixture()
def clean_db(db):
    db.rollback()
    _truncate()
    yield db
    # The test session must release its locks before TRUNCATE can take them.
    db.rollback()
    db.close()
    _truncate()


@pytest.fixture()
def business(clean_db):
    """A bootstrapped Elegant Baby with all 53 agents, no demo data."""
    from app.models import Business
    from app.seed import bootstrap_business

    asyncio.run(
        bootstrap_business(
            clean_db, owner_email="owner@example.com", owner_password="test-password-1234"
        )
    )
    return clean_db.query(Business).filter_by(slug="elegant-baby").first()


@pytest.fixture()
def seeded(clean_db, business):
    from app.seed import seed_demo_data

    asyncio.run(seed_demo_data(clean_db, business, days=45))
    return business


@pytest.fixture()
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture()
def owner_token(client, business):
    r = client.post(
        "/api/auth/login",
        json={"email": "owner@example.com", "password": "test-password-1234"},
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture()
def auth(owner_token):
    return {"Authorization": f"Bearer {owner_token}"}


@pytest.fixture()
def owner_user(clean_db, business):
    """The bootstrapped owner, as a User row — the personal workspace is scoped
    to a user, not to a business."""
    from app.models import User

    return clean_db.query(User).filter_by(email="owner@example.com").first()


@pytest.fixture()
def personal(clean_db, owner_user):
    """The owner with their ten personal agents installed, and nothing else."""
    from app.personal.install import install

    install(clean_db, owner_user)
    clean_db.flush()
    return owner_user
