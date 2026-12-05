"""Runs one task with one agent, end to end.

Responsibilities, in order:
  context  -> retrieve memory, objectives, budget, prior learnings
  preflight-> cost estimate, budget hard stop, emergency stop, agent enabled
  model    -> provider call with retries, JSON extraction, envelope validation
  effects  -> metrics written, approvals raised, delegations created, memory updated
  accounting-> AgentRun row, spend ledger, agent counters, activity events
"""
from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import budget, events
from ..config import get_settings
from ..llm.base import LLMError, extract_json
from ..llm.pricing import cost_qar
from ..llm.registry import get_provider, model_for
from ..models import Agent, AgentRun, Business, Objective, Task
from ..tools.analysis import prior_learnings
from ..tools.registry import ToolContext, call_tool
from .catalog import AGENTS_BY_SLUG
from .contract import validate_envelope
from .prompts import build_context_block

TOKEN_ESTIMATE_IN = 3000   # typical system+context size for one run
TOKEN_ESTIMATE_OUT = 1200


class AgentUnavailable(RuntimeError):
    pass


def estimate_cost(agent_slug: str, provider_name: str | None = None) -> tuple[float, bool, str]:
    p = get_provider(provider_name)
    model = model_for(p.name, "standard")
    cost, estimated = cost_qar(p.name, model, TOKEN_ESTIMATE_IN, TOKEN_ESTIMATE_OUT)
    return cost, estimated, f"{p.name}/{model}"


async def _build_context(db: Session, business: Business, agent: Agent, task: Task) -> tuple[str, list[dict]]:
    from ..memory.store import search

    definition = AGENTS_BY_SLUG[agent.slug]
    query = " ".join(
        filter(None, [task.title, task.description or "", " ".join(map(str, (task.payload or {}).values()))])
    )[:2000]
    retrieved = await search(
        db, business_id=business.id, query=query, kinds=definition.memory_scopes or None, limit=8
    )
    objectives = [
        {
            "title": o.title, "metric_key": o.metric_key,
            "baseline_value": float(o.baseline_value) if o.baseline_value is not None else None,
            "target_value": float(o.target_value) if o.target_value is not None else None,
            "unit": o.unit, "horizon": o.horizon, "priority": o.priority,
        }
        for o in db.scalars(
            select(Objective).where(
                Objective.business_id == business.id, Objective.status == "active"
            )
        ).all()
    ]
    roster = [
        {"slug": r.slug, "name": r.name, "department": r.department_key}
        for r in db.scalars(
            select(Agent).where(Agent.business_id == business.id, Agent.enabled.is_(True))
        ).all()
    ]
    ctx = build_context_block(
        business={
            "name": business.name, "name_ar": business.name_ar, "industry": business.industry,
            "market": business.market, "currency": business.currency, "locales": business.locales,
            "brand": (business.brand or {}),
        },
        objectives=objectives,
        retrieved=retrieved,
        roster=roster,
        budget=budget.position(db, business.id),
        task={
            "title": task.title, "description": task.description,
            "requested_by": task.requested_by, "payload": task.payload or {},
        },
        prior_learnings=prior_learnings(db, business.id, limit=12),
    )
    return ctx, retrieved


async def run_task(
    db: Session,
    *,
    business: Business,
    task: Task,
    provider_name: str | None = None,
    actor: str = "system",
) -> dict:
    s = get_settings()
    if s.emergency_stop:
        raise AgentUnavailable("emergency stop is engaged")
    if task.agent_id is None:
        raise AgentUnavailable("task has no assigned agent")
    agent = db.get(Agent, task.agent_id)
    if agent is None:
        raise AgentUnavailable("assigned agent not found")
    if not agent.enabled or agent.status in ("paused", "disabled"):
        raise AgentUnavailable(f"agent '{agent.slug}' is {agent.status}")
    definition = AGENTS_BY_SLUG.get(agent.slug)
    if definition is None:
        raise AgentUnavailable(f"agent '{agent.slug}' is not in the catalogue")

    est_cost, est_flag, est_model = estimate_cost(agent.slug, provider_name)
    ok, reason = budget.check(db, business.id, est_cost)
    if not ok:
        task.status = "blocked"
        task.error = f"budget: {reason}"
        paused = budget.enforce_pause(db, business.id)
        events.emit(
            db, business_id=business.id, event_type="budget.blocked",
            message=f"Task '{task.title}' blocked: {reason}",
            level="error", agent_slug=agent.slug, task_id=task.id,
            data={"paused_workflows": paused, "estimate_qar": est_cost},
        )
        db.commit()
        return {"status": "blocked", "reason": reason, "estimate_qar": est_cost}

    task.status = "running"
    task.attempts = (task.attempts or 0) + 1
    task.started_at = task.started_at or datetime.now(timezone.utc)
    task.cost_estimate_qar = est_cost
    task.progress = 10
    agent.status = "working"
    agent.current_task_id = task.id
    events.emit(
        db, business_id=business.id, event_type="agent.started",
        message=f"{agent.name} started '{task.title}'",
        agent_slug=agent.slug, department_key=agent.department_key, task_id=task.id,
        data={"attempt": task.attempts, "estimate_qar": est_cost, "model": est_model},
    )
    db.commit()

    system_prompt = agent.system_prompt
    context, retrieved = await _build_context(db, business, agent, task)
    task.progress = 35
    db.commit()

    provider = get_provider(provider_name)
    model = model_for(provider.name, definition.model_tier, None)
    run = AgentRun(
        business_id=business.id, agent_id=agent.id, task_id=task.id, status="running",
        attempt=task.attempts, provider=provider.name, model=model,
        input={"system_chars": len(system_prompt), "context_chars": len(context),
               "task": {"title": task.title, "payload": task.payload or {}}},
        retrieved=[{"doc_id": r["doc_id"], "title": r["title"], "score": r["score"],
                    "kind": r["kind"], "data_quality": r["data_quality"]} for r in retrieved],
    )
    db.add(run)
    db.commit()

    tool_ctx = ToolContext(
        db=db, business=business, agent_row=agent, agent_def=definition, task=task, actor=actor
    )

    last_error: str | None = None
    result = None
    for attempt in range(1, max(1, definition.max_retries) + 1):
        try:
            result = await provider.complete(
                system=system_prompt,
                user=context,
                model=model,
                temperature=float(definition.temperature),
                max_tokens=4096,
                json_mode=True,
            )
            break
        except LLMError as exc:
            last_error = str(exc)
            if not getattr(exc, "retryable", False) or attempt >= definition.max_retries:
                break
            await asyncio.sleep(1.5 * attempt)
        except Exception as exc:  # pragma: no cover
            last_error = f"{type(exc).__name__}: {exc}"
            break

    if result is None:
        run.status = "failed"
        run.error = last_error
        run.finished_at = datetime.now(timezone.utc)
        agent.status = "failed"
        agent.runs_failed = (agent.runs_failed or 0) + 1
        agent.current_task_id = None
        task.status = "failed" if task.attempts >= s.max_agent_runs_per_task else "queued"
        task.error = last_error
        events.emit(
            db, business_id=business.id, event_type="agent.failed",
            message=f"{agent.name} failed on '{task.title}': {last_error}",
            level="error", agent_slug=agent.slug, department_key=agent.department_key,
            task_id=task.id, data={"attempt": task.attempts, "escalated": task.status == "failed"},
        )
        db.commit()
        return {"status": "failed", "error": last_error}

    envelope, problems = validate_envelope(extract_json(result.text)[0])
    if problems:
        run.output = {"envelope_problems": problems}
    task.progress = 70
    db.commit()

    # --- effects -------------------------------------------------------
    effects: dict = {"metrics_written": [], "approvals": [], "delegations": [], "errors": []}

    for m in envelope["metrics_observed"]:
        try:
            await call_tool(tool_ctx, "metrics.write", m) if "metrics.write" in definition.tools else None
            if "metrics.write" in definition.tools:
                effects["metrics_written"].append(m["metric_key"])
        except Exception as exc:
            effects["errors"].append(f"metrics.write({m.get('metric_key')}): {exc}")

    for a in envelope["approval_requests"]:
        if "approvals.request" not in definition.tools:
            effects["errors"].append(
                f"agent does not hold approvals.request; request '{a['title']}' not raised"
            )
            continue
        try:
            res = await call_tool(
                tool_ctx, "approvals.request",
                {"kind": a["kind"], "title": a["title"], "summary": a["reason"],
                 "risk": a["risk"], "estimated_cost_qar": a["estimated_cost_qar"],
                 "reversible": a["reversible"], "payload": a["payload"]},
            )
            effects["approvals"].append(res["approval_id"])
        except Exception as exc:
            effects["errors"].append(f"approvals.request: {exc}")

    for d in envelope["delegations"]:
        if d["agent"] not in AGENTS_BY_SLUG:
            effects["errors"].append(f"delegation to unknown agent '{d['agent']}' dropped")
            continue
        if "tasks.delegate" not in definition.tools and "tasks.create" not in definition.tools:
            effects["errors"].append("agent cannot delegate; delegation dropped")
            continue
        tool = "tasks.delegate" if "tasks.delegate" in definition.tools else "tasks.create"
        try:
            res = await call_tool(
                tool_ctx, tool,
                {"agent": d["agent"], "title": d["title"], "description": d["question"],
                 "priority": d["priority"], "payload": d["payload"]},
            )
            effects["delegations"].append(res["task_id"])
        except Exception as exc:
            effects["errors"].append(f"{tool}: {exc}")

    if "memory.write" in definition.tools and envelope["summary"]:
        try:
            await call_tool(
                tool_ctx, "memory.write",
                {"kind": "result", "title": f"{agent.name}: {task.title}"[:300],
                 "body": _memory_body(envelope),
                 "data_quality": "estimate" if result.simulated else "actual",
                 "confidence": envelope["confidence"],
                 "tags": [agent.slug, agent.department_key, "agent-output"]},
            )
        except Exception as exc:
            effects["errors"].append(f"memory.write: {exc}")

    # --- accounting ----------------------------------------------------
    cost, cost_estimated = cost_qar(result.provider, result.model, result.tokens_in, result.tokens_out)
    budget.record(
        db, business_id=business.id, kind="llm", amount_qar=cost, provider=result.provider,
        model=result.model, tokens_in=result.tokens_in, tokens_out=result.tokens_out,
        agent_slug=agent.slug, task_id=task.id, estimated=cost_estimated,
        note="offline deterministic engine (no model call)" if result.simulated else None,
    )
    budget.enforce_pause(db, business.id)

    run.status = "completed"
    run.output = {**envelope, "envelope_problems": problems, "effects": effects,
                  "simulated": result.simulated}
    run.tool_calls = tool_ctx.calls
    run.tokens_in = result.tokens_in
    run.tokens_out = result.tokens_out
    run.cost_qar = cost
    run.latency_ms = result.latency_ms
    run.finished_at = datetime.now(timezone.utc)

    agent.status = "idle"
    agent.current_task_id = None
    agent.runs_total = (agent.runs_total or 0) + 1
    agent.tokens_total = (agent.tokens_total or 0) + result.tokens_in + result.tokens_out
    agent.cost_total_qar = float(agent.cost_total_qar or 0) + cost
    agent.last_run_at = datetime.now(timezone.utc)

    needs_approval = bool(effects["approvals"])
    task.status = "awaiting_approval" if needs_approval else "review"
    task.result = {"envelope": envelope, "effects": effects, "run_id": str(run.id)}
    task.cost_actual_qar = float(task.cost_actual_qar or 0) + cost
    task.progress = 90 if needs_approval else 100
    task.finished_at = datetime.now(timezone.utc)
    if effects["approvals"]:
        task.approval_id = uuid.UUID(effects["approvals"][0])

    events.emit(
        db, business_id=business.id, event_type="agent.completed",
        message=f"{agent.name} finished '{task.title}' — {envelope['summary'][:200]}",
        agent_slug=agent.slug, department_key=agent.department_key, task_id=task.id,
        data={"cost_qar": cost, "tokens": result.tokens_in + result.tokens_out,
              "approvals": effects["approvals"], "delegations": effects["delegations"],
              "simulated": result.simulated, "confidence": envelope["confidence"]},
    )
    db.commit()
    return {
        "status": task.status,
        "run_id": str(run.id),
        "envelope": envelope,
        "effects": effects,
        "cost_qar": cost,
        "cost_estimated": cost_estimated,
        "provider": result.provider,
        "model": result.model,
        "simulated": result.simulated,
        "envelope_problems": problems,
        "latency_ms": result.latency_ms,
        "tokens": {"in": result.tokens_in, "out": result.tokens_out},
    }


def _memory_body(env: dict) -> str:
    parts = [env["summary"], ""]
    if env["findings"]:
        parts.append("Findings:")
        parts += [
            f"- [{f['data_quality']}] {f['statement']}" + (f" (evidence: {f['evidence']})" if f["evidence"] else "")
            for f in env["findings"]
        ]
        parts.append("")
    if env["recommendations"]:
        parts.append("Recommendations:")
        parts += [
            f"- [{r['priority']}] {r['action']} → {r['expected_outcome']}" for r in env["recommendations"]
        ]
        parts.append("")
    if env["data_gaps"]:
        parts.append("Data gaps:")
        parts += [f"- {g}" for g in env["data_gaps"]]
    return "\n".join(parts).strip()
