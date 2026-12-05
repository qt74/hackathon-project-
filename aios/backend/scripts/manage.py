#!/usr/bin/env python
"""Operator CLI.

  python scripts/manage.py init --owner-email you@example.com --owner-password '...'
  python scripts/manage.py seed
  python scripts/manage.py run <workflow_key> [--force]
  python scripts/manage.py report [daily|weekly|monthly]
  python scripts/manage.py scan
  python scripts/manage.py status
  python scripts/manage.py gen-migration
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import select  # noqa: E402

from app.db import SessionLocal, db_health, init_schema  # noqa: E402
from app.models import Business  # noqa: E402


def _business(db, slug: str | None):
    if slug:
        b = db.scalars(select(Business).where(Business.slug == slug)).first()
    else:
        b = db.scalars(select(Business).order_by(Business.created_at)).first()
    if b is None:
        raise SystemExit("no business found — run `init` first")
    return b


async def cmd_init(args):
    from app.seed import bootstrap_business

    init_schema()
    db = SessionLocal()
    res = await bootstrap_business(
        db, owner_email=args.owner_email, owner_password=args.owner_password
    )
    print(json.dumps(res, indent=2))


async def cmd_seed(args):
    from app.seed import seed_demo_data

    db = SessionLocal()
    b = _business(db, args.slug)
    print(json.dumps(await seed_demo_data(db, b, days=args.days), indent=2))


async def cmd_run(args):
    from app.graph.runner import run_workflow

    db = SessionLocal()
    b = _business(db, args.slug)
    res = await run_workflow(
        db, business=b, key=args.key, trigger="manual", actor="cli",
        force=args.force, state=json.loads(args.state) if args.state else None,
    )
    print(json.dumps(res, indent=2, default=str)[: args.max_chars])


async def cmd_report(args):
    from app.orchestrator.brain import executive_report

    db = SessionLocal()
    b = _business(db, args.slug)
    res = executive_report(db, b, kind=args.kind)
    print(res["body_md"])


async def cmd_scan(args):
    from app.tools.security_scan import run_scan

    db = SessionLocal()
    b = _business(db, args.slug)
    print(json.dumps(run_scan(db, b.id), indent=2))


async def cmd_status(args):
    from app import budget
    from app.agents.catalog import AGENTS
    from app.llm.registry import provider_status
    from app.memory.store import stats
    from app.tools.analysis import improvement_funnel

    db = SessionLocal()
    print(json.dumps({"database": db_health()}, indent=2))
    b = db.scalars(select(Business).order_by(Business.created_at)).first()
    if not b:
        print("no business yet")
        return
    print(json.dumps({
        "business": b.name, "agents_in_catalogue": len(AGENTS),
        "providers": provider_status(), "memory": stats(db, b.id),
        "budget": budget.position(db, b.id), "improvement": improvement_funnel(db, b.id),
    }, indent=2, default=str))


async def cmd_gen_migration(args):
    from sqlalchemy.schema import CreateIndex, CreateTable

    from app.db import engine
    from app.models import Base

    lines = [
        "-- AI Company OS — initial schema",
        "-- GENERATED from app/models.py by scripts/manage.py gen-migration.",
        "-- Do not hand-edit: change the models and regenerate.",
        "",
        "CREATE EXTENSION IF NOT EXISTS pgcrypto;",
        "-- pgvector is optional. If present, memory_chunks.embedding can be migrated",
        "-- to a vector column; the application detects it at runtime.",
        "-- CREATE EXTENSION IF NOT EXISTS vector;",
        "",
    ]
    for table in Base.metadata.sorted_tables:
        lines.append(str(CreateTable(table).compile(engine)).strip() + ";")
        lines.append("")
        for idx in table.indexes:
            lines.append(str(CreateIndex(idx).compile(engine)).strip() + ";")
        if table.indexes:
            lines.append("")
    path = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "migrations", "001_init.sql"
    )
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    print(f"wrote {path} ({len(Base.metadata.sorted_tables)} tables)")


def main():
    p = argparse.ArgumentParser(prog="manage")
    p.add_argument("--slug", default=None)
    sub = p.add_subparsers(dest="cmd", required=True)

    i = sub.add_parser("init"); i.add_argument("--owner-email"); i.add_argument("--owner-password")
    i.set_defaults(fn=cmd_init)
    s = sub.add_parser("seed"); s.add_argument("--days", type=int, default=60); s.set_defaults(fn=cmd_seed)
    r = sub.add_parser("run"); r.add_argument("key"); r.add_argument("--force", action="store_true")
    r.add_argument("--state", default=None)
    r.add_argument("--max-chars", type=int, default=100000); r.set_defaults(fn=cmd_run)
    rp = sub.add_parser("report"); rp.add_argument("kind", nargs="?", default="daily"); rp.set_defaults(fn=cmd_report)
    sub.add_parser("scan").set_defaults(fn=cmd_scan)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    sub.add_parser("gen-migration").set_defaults(fn=cmd_gen_migration)

    args = p.parse_args()
    asyncio.run(args.fn(args))


if __name__ == "__main__":
    main()
