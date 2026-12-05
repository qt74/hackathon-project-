"""A small stateful graph executor.

Why not LangGraph: the orchestration this OS needs is a persisted,
resumable, cost-capped DAG over a handful of nodes, with every transition
written to Postgres so the owner can audit it. That is ~150 lines here, with no
extra dependency, no version coupling, and a node contract that is a plain
async function. The trade-off is that we do not get LangGraph's checkpointing
backends or its streaming helpers — neither is needed, because state is
persisted on WorkflowRun and streaming goes through the SSE bus.

Node contract:
    async def node(state: dict, ctx: GraphContext) -> dict
It returns a *patch* merged into the state. Two reserved keys:
    "__next__": the key of the node to run next (conditional edges)
    "__halt__": a reason string; the run stops cleanly (e.g. awaiting approval)
"""
from __future__ import annotations

import traceback
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Awaitable, Callable

from sqlalchemy.orm import Session

from .. import budget, events
from ..models import Business, Workflow, WorkflowRun

NodeFn = Callable[[dict, "GraphContext"], Awaitable[dict]]


@dataclass
class GraphContext:
    db: Session
    business: Business
    run: WorkflowRun
    workflow: Workflow
    actor: str = "system"
    cost_cap_qar: float = 10.0
    spent_at_start: float = 0.0

    def cost_so_far(self) -> float:
        pos = budget.position(self.db, self.business.id)
        return round(pos["daily_spent"] - self.spent_at_start, 4)


@dataclass
class Node:
    key: str
    fn: NodeFn
    next: str | None = None
    label: str = ""
    retries: int = 0


@dataclass
class Graph:
    key: str
    name: str
    entry: str
    nodes: dict[str, Node] = field(default_factory=dict)
    description: str = ""

    def add(self, node: Node) -> "Graph":
        self.nodes[node.key] = node
        return self

    def definition(self) -> dict:
        return {
            "key": self.key,
            "name": self.name,
            "description": self.description,
            "entry": self.entry,
            "nodes": [
                {"key": n.key, "label": n.label or n.key, "next": n.next, "retries": n.retries}
                for n in self.nodes.values()
            ],
        }

    async def run(self, ctx: GraphContext, state: dict | None = None, *, max_steps: int = 40) -> dict:
        state = dict(state or {})
        node_log: list[dict] = []
        current = self.entry
        steps = 0
        status = "completed"
        error: str | None = None

        events.emit(
            ctx.db, business_id=ctx.business.id, event_type="workflow.started",
            message=f"Workflow '{self.name}' started",
            data={"workflow": self.key, "run_id": str(ctx.run.id), "trigger": ctx.run.trigger},
        )
        ctx.db.commit()

        while current and steps < max_steps:
            node = self.nodes.get(current)
            if node is None:
                status, error = "failed", f"unknown node '{current}'"
                break
            steps += 1
            started = datetime.now(timezone.utc)
            attempt = 0
            patch: dict | None = None
            node_error: str | None = None
            while attempt <= node.retries:
                attempt += 1
                try:
                    patch = await node.fn(state, ctx)
                    node_error = None
                    break
                except Exception as exc:
                    node_error = f"{type(exc).__name__}: {exc}"
                    if attempt > node.retries:
                        break

            entry = {
                "node": node.key,
                "label": node.label or node.key,
                "attempt": attempt,
                "started_at": started.isoformat(),
                "ms": int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
                "ok": node_error is None,
                "error": node_error,
                "cost_so_far_qar": ctx.cost_so_far(),
            }
            node_log.append(entry)
            ctx.run.node_log = node_log
            ctx.run.state = _jsonable(state)
            ctx.db.commit()

            if node_error:
                status, error = "failed", f"node '{node.key}': {node_error}"
                events.emit(
                    ctx.db, business_id=ctx.business.id, event_type="workflow.node_failed",
                    message=f"Workflow '{self.name}' failed at '{node.key}': {node_error}",
                    level="error",
                    data={"workflow": self.key, "run_id": str(ctx.run.id), "node": node.key,
                          "traceback": traceback.format_exc()[-1500:]},
                )
                break

            patch = patch or {}
            halt = patch.pop("__halt__", None)
            nxt = patch.pop("__next__", None)
            state.update(patch)

            spent = ctx.cost_so_far()
            if ctx.cost_cap_qar and spent > ctx.cost_cap_qar:
                status = "halted"
                error = (
                    f"cost cap reached: {spent:.4f} QAR spent of {ctx.cost_cap_qar:.2f} QAR cap"
                )
                events.emit(
                    ctx.db, business_id=ctx.business.id, event_type="workflow.cost_cap",
                    message=f"Workflow '{self.name}' stopped at its cost cap ({spent:.2f} QAR)",
                    level="warn",
                    data={"workflow": self.key, "run_id": str(ctx.run.id)},
                )
                break

            if halt:
                status = "halted"
                error = halt
                events.emit(
                    ctx.db, business_id=ctx.business.id, event_type="workflow.halted",
                    message=f"Workflow '{self.name}' paused: {halt}",
                    level="warn",
                    data={"workflow": self.key, "run_id": str(ctx.run.id), "node": node.key},
                )
                break

            current = nxt if nxt is not None else node.next

        if steps >= max_steps and status == "completed":
            status, error = "failed", f"exceeded {max_steps} steps (possible loop)"

        ctx.run.status = status
        ctx.run.error = error
        ctx.run.state = _jsonable(state)
        ctx.run.node_log = node_log
        ctx.run.cost_qar = ctx.cost_so_far()
        ctx.run.finished_at = datetime.now(timezone.utc)
        ctx.workflow.last_run_at = datetime.now(timezone.utc)
        ctx.workflow.runs_today = (ctx.workflow.runs_today or 0) + 1
        events.emit(
            ctx.db, business_id=ctx.business.id,
            event_type=f"workflow.{status}",
            message=f"Workflow '{self.name}' {status}"
                    + (f": {error}" if error else f" in {steps} step(s)"),
            level="error" if status == "failed" else "info",
            data={"workflow": self.key, "run_id": str(ctx.run.id), "steps": steps,
                  "cost_qar": ctx.run.cost_qar},
        )
        ctx.db.commit()
        return {
            "run_id": str(ctx.run.id),
            "workflow": self.key,
            "status": status,
            "error": error,
            "steps": steps,
            "cost_qar": float(ctx.run.cost_qar or 0),
            "node_log": node_log,
            "state": _jsonable(state),
        }


def _jsonable(obj):
    if isinstance(obj, dict):
        return {str(k): _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_jsonable(v) for v in obj]
    if isinstance(obj, uuid.UUID):
        return str(obj)
    if isinstance(obj, datetime):
        return obj.isoformat()
    if isinstance(obj, (str, int, float, bool)) or obj is None:
        return obj
    return str(obj)
