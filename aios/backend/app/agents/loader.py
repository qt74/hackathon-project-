"""Sync the catalogue into the database for a business."""
from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Agent, Department
from .catalog import AGENTS, DEPARTMENTS, AgentDef
from .prompts import build_system_prompt
from .tools_spec import FORBIDDEN_FOR_AGENTS, TOOLS


def _validate(a: AgentDef) -> None:
    unknown = [t for t in a.tools if t not in TOOLS]
    if unknown:
        raise ValueError(f"agent '{a.slug}' references unknown tools: {unknown}")
    forbidden = [t for t in a.tools if t in FORBIDDEN_FOR_AGENTS]
    if forbidden:
        raise ValueError(f"agent '{a.slug}' holds forbidden tools: {forbidden}")


def sync(db: Session, business_id: uuid.UUID) -> dict:
    """Idempotent. Run history, status and counters survive a re-sync."""
    created_d = updated_d = created_a = updated_a = 0

    for d in DEPARTMENTS:
        row = db.scalars(
            select(Department).where(
                Department.business_id == business_id, Department.key == d.key
            )
        ).first()
        if row is None:
            db.add(
                Department(
                    business_id=business_id, key=d.key, name=d.name, name_ar=d.name_ar,
                    mandate=d.mandate, mandate_ar=d.mandate_ar, colour=d.colour,
                    sort_order=d.sort_order,
                )
            )
            created_d += 1
        else:
            row.name, row.name_ar = d.name, d.name_ar
            row.mandate, row.mandate_ar = d.mandate, d.mandate_ar
            row.colour, row.sort_order = d.colour, d.sort_order
            updated_d += 1
    db.flush()

    for a in AGENTS:
        _validate(a)
        prompt = build_system_prompt(a)
        row = db.scalars(
            select(Agent).where(Agent.business_id == business_id, Agent.slug == a.slug)
        ).first()
        fields = dict(
            name=a.name, name_ar=a.name_ar, department_key=a.department,
            role_title=a.role_title, seniority=a.seniority, reports_to=a.reports_to,
            system_prompt=prompt, responsibilities=a.responsibilities, tools=a.tools,
            permissions=a.permissions, memory_scopes=a.memory_scopes, kpis=a.kpis,
            escalation={"escalate_when": a.escalate_when}, model_pref=a.model_tier,
            temperature=a.temperature,
            input_schema={
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "description": {"type": "string"},
                    "payload": {"type": "object"},
                },
                "required": ["title"],
            },
            output_schema={"$ref": "app.agents.contract:ENVELOPE_SCHEMA"},
        )
        if row is None:
            db.add(Agent(business_id=business_id, slug=a.slug, **fields))
            created_a += 1
        else:
            for k, v in fields.items():
                setattr(row, k, v)
            updated_a += 1
    db.flush()
    return {
        "departments_created": created_d, "departments_updated": updated_d,
        "agents_created": created_a, "agents_updated": updated_a,
        "agents_total": len(AGENTS),
    }
