"""The output contract every one of the 53 agents must satisfy.

A shared envelope is what makes 53 agents composable instead of 53 chatbots:
the Brain can read any agent's output, the task engine can act on it, and the
UI can render it, without knowing which agent produced it.

``validate_envelope`` is deliberately permissive about extra keys and strict
about the shape of the keys it knows, and it *repairs* rather than rejects
wherever repair is unambiguous — an LLM that returns a string where a list was
expected should not fail a business workflow.
"""
from __future__ import annotations

from typing import Any

DATA_QUALITY = {"actual", "estimate", "target", "unavailable", "seed_sample"}
PRIORITIES = {"p0", "p1", "p2", "p3"}
RISKS = {"low", "medium", "high", "critical"}

ENVELOPE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["summary"],
    "properties": {
        "summary": {"type": "string", "description": "2-5 sentences, the answer itself"},
        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
        "findings": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["statement"],
                "properties": {
                    "statement": {"type": "string"},
                    "evidence": {"type": "string", "description": "source, link or dataset"},
                    "data_quality": {"enum": sorted(DATA_QUALITY)},
                    "confidence": {"type": "number"},
                },
            },
        },
        "recommendations": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["action"],
                "properties": {
                    "action": {"type": "string"},
                    "expected_outcome": {"type": "string"},
                    "metric_key": {"type": "string"},
                    "priority": {"enum": sorted(PRIORITIES)},
                    "cost_qar": {"type": "number"},
                    "effort": {"type": "string"},
                    "owner_agent": {"type": "string"},
                },
            },
        },
        "approval_requests": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["kind", "title"],
                "properties": {
                    "kind": {"type": "string"},
                    "title": {"type": "string"},
                    "reason": {"type": "string"},
                    "estimated_cost_qar": {"type": "number"},
                    "risk": {"enum": sorted(RISKS)},
                    "reversible": {"type": "boolean"},
                    "payload": {"type": "object"},
                },
            },
        },
        "delegations": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["agent", "title"],
                "properties": {
                    "agent": {"type": "string"},
                    "title": {"type": "string"},
                    "question": {"type": "string"},
                    "priority": {"enum": sorted(PRIORITIES)},
                    "payload": {"type": "object"},
                },
            },
        },
        "metrics_observed": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["metric_key", "data_quality"],
                "properties": {
                    "metric_key": {"type": "string"},
                    "value": {"type": ["number", "null"]},
                    "unit": {"type": "string"},
                    "data_quality": {"enum": sorted(DATA_QUALITY)},
                    "source": {"type": "string"},
                    "note": {"type": "string"},
                },
            },
        },
        "data_gaps": {"type": "array", "items": {"type": "string"}},
        "artifact": {"type": "object", "description": "agent-specific payload"},
    },
}

EMPTY_ENVELOPE: dict[str, Any] = {
    "summary": "",
    "confidence": 0.0,
    "findings": [],
    "recommendations": [],
    "approval_requests": [],
    "delegations": [],
    "metrics_observed": [],
    "data_gaps": [],
    "artifact": {},
}


def _as_list(v: Any) -> list:
    if v is None:
        return []
    if isinstance(v, list):
        return v
    return [v]


def _as_obj_list(v: Any, text_key: str) -> list[dict]:
    """Coerce ``["a", "b"]`` or ``"a"`` into ``[{text_key: "a"}, ...]``."""
    out: list[dict] = []
    for item in _as_list(v):
        if isinstance(item, dict):
            out.append(item)
        elif item is not None:
            out.append({text_key: str(item)})
    return out


def _clamp01(v: Any, default: float = 0.5) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    return max(0.0, min(1.0, f))


def validate_envelope(raw: Any) -> tuple[dict, list[str]]:
    """Return ``(envelope, problems)``. Never raises.

    ``problems`` is advisory: the runner records it on the AgentRun so the
    performance monitor can see which agents keep returning malformed output,
    but a repairable envelope still flows through the business workflow.
    """
    problems: list[str] = []
    env = dict(EMPTY_ENVELOPE)
    env["findings"] = []
    env["recommendations"] = []
    env["approval_requests"] = []
    env["delegations"] = []
    env["metrics_observed"] = []
    env["data_gaps"] = []
    env["artifact"] = {}

    if not isinstance(raw, dict):
        problems.append("output was not a JSON object")
        env["summary"] = str(raw)[:4000] if raw is not None else ""
        return env, problems

    summary = raw.get("summary") or raw.get("answer") or raw.get("result") or ""
    if not isinstance(summary, str):
        summary = str(summary)
    if not summary.strip():
        problems.append("missing 'summary'")
    env["summary"] = summary.strip()[:8000]
    env["confidence"] = _clamp01(raw.get("confidence"), 0.5)

    for f in _as_obj_list(raw.get("findings"), "statement"):
        dq = f.get("data_quality")
        if dq not in DATA_QUALITY:
            if dq is not None:
                problems.append(f"finding data_quality '{dq}' not recognised")
            dq = "estimate"
        env["findings"].append(
            {
                "statement": str(f.get("statement", ""))[:2000],
                "evidence": str(f.get("evidence", "") or "")[:1000],
                "data_quality": dq,
                "confidence": _clamp01(f.get("confidence"), 0.5),
            }
        )

    for r in _as_obj_list(raw.get("recommendations"), "action"):
        pr = r.get("priority") if r.get("priority") in PRIORITIES else "p2"
        try:
            cost = float(r.get("cost_qar") or 0)
        except (TypeError, ValueError):
            cost = 0.0
        env["recommendations"].append(
            {
                "action": str(r.get("action", ""))[:2000],
                "expected_outcome": str(r.get("expected_outcome", "") or "")[:1000],
                "metric_key": str(r.get("metric_key", "") or "")[:64],
                "priority": pr,
                "cost_qar": max(0.0, cost),
                "effort": str(r.get("effort", "") or "")[:64],
                "owner_agent": str(r.get("owner_agent", "") or "")[:64],
            }
        )

    for a in _as_obj_list(raw.get("approval_requests"), "title"):
        risk = a.get("risk") if a.get("risk") in RISKS else "medium"
        try:
            cost = float(a.get("estimated_cost_qar") or 0)
        except (TypeError, ValueError):
            cost = 0.0
        kind = str(a.get("kind", "") or "other")[:32]
        env["approval_requests"].append(
            {
                "kind": kind,
                "title": str(a.get("title", ""))[:300],
                "reason": str(a.get("reason", "") or "")[:2000],
                "estimated_cost_qar": max(0.0, cost),
                "risk": risk,
                "reversible": bool(a.get("reversible", True)),
                "payload": a.get("payload") if isinstance(a.get("payload"), dict) else {},
            }
        )

    for d in _as_obj_list(raw.get("delegations"), "title"):
        if not d.get("agent"):
            problems.append("delegation without an agent slug was dropped")
            continue
        env["delegations"].append(
            {
                "agent": str(d["agent"])[:64],
                "title": str(d.get("title", "") or d.get("question", ""))[:300],
                "question": str(d.get("question", "") or "")[:2000],
                "priority": d.get("priority") if d.get("priority") in PRIORITIES else "p2",
                "payload": d.get("payload") if isinstance(d.get("payload"), dict) else {},
            }
        )

    for m in _as_obj_list(raw.get("metrics_observed"), "metric_key"):
        key = str(m.get("metric_key", "") or "")[:64]
        if not key:
            continue
        dq = m.get("data_quality") if m.get("data_quality") in DATA_QUALITY else "estimate"
        val: float | None
        try:
            val = float(m["value"]) if m.get("value") is not None else None
        except (TypeError, ValueError):
            val = None
            dq = "unavailable"
        env["metrics_observed"].append(
            {
                "metric_key": key,
                "value": val,
                "unit": str(m.get("unit", "") or "")[:24],
                "data_quality": dq,
                "source": str(m.get("source", "") or "agent")[:64],
                "note": str(m.get("note", "") or "")[:500],
            }
        )

    env["data_gaps"] = [str(g)[:500] for g in _as_list(raw.get("data_gaps")) if g]
    art = raw.get("artifact")
    env["artifact"] = art if isinstance(art, dict) else ({"value": art} if art else {})
    return env, problems
