"""The Brain: assess → plan → dispatch → review → verify → report.

Every step here is deterministic Python over the business's own records. The
``ceo-brain`` agent is called to *narrate and re-rank* the plan, never to invent
it — so with no AI key the company still triages, assigns, reviews and verifies;
it just does not editorialise.
"""
from __future__ import annotations

import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import budget, events
from ..agents.catalog import AGENTS_BY_SLUG
from ..models import (
    Agent,
    AgentRun,
    Approval,
    Business,
    Experiment,
    Objective,
    Report,
    Task,
    Weakness,
)
from ..tools import competitive
from ..tools.analysis import (
    business_health,
    improvement_funnel,
    metric_series,
    prior_learnings,
    record_derived_metrics,
)

MAX_OPEN_TASKS_PER_AGENT = 3


# ---------------------------------------------------------------------------
# 1. Assess
# ---------------------------------------------------------------------------
def assess(db: Session, business: Business) -> dict:
    # Refresh what the system can measure about itself first, so the health
    # check reads this month's real AI cost and the current competitive score
    # instead of reporting them as unavailable.
    record_derived_metrics(db, business.id)
    health = business_health(db, business.id)
    scores = competitive.score_all(db, business_id=business.id, persist=False)
    funnel = improvement_funnel(db, business.id)
    pos = budget.position(db, business.id)

    objectives = db.scalars(
        select(Objective).where(Objective.business_id == business.id, Objective.status == "active")
    ).all()
    obj_view = []
    for o in objectives:
        cur = None
        if o.metric_key:
            s = metric_series(db, business.id, o.metric_key, days=90)
            cur = s["latest"]["value"] if s["latest"] else None
        base = float(o.baseline_value) if o.baseline_value is not None else None
        target = float(o.target_value) if o.target_value is not None else None
        progress = None
        if None not in (cur, base, target) and target != base:
            progress = round(100 * (cur - base) / (target - base), 1)
        obj_view.append(
            {
                "id": str(o.id), "title": o.title, "metric_key": o.metric_key,
                "baseline": base, "target": target, "current": cur, "unit": o.unit,
                "progress_pct": progress, "priority": o.priority, "horizon": o.horizon,
                "status": "no_data" if cur is None else "on_track" if (progress or 0) >= 50 else "behind",
            }
        )

    open_tasks = db.scalars(
        select(Task).where(
            Task.business_id == business.id,
            Task.status.in_(["queued", "running", "review", "awaiting_approval", "blocked"]),
        )
    ).all()
    pending_approvals = db.scalars(
        select(Approval).where(Approval.business_id == business.id, Approval.status == "pending")
    ).all()

    return {
        "assessed_at": datetime.now(timezone.utc).isoformat(),
        "objectives": obj_view,
        "health": health,
        "competitive": {
            "us_total": (scores["us"] or {}).get("total"),
            "us_coverage": (scores["us"] or {}).get("coverage"),
            "leader": (scores["competitors"][0]["name"] if scores["competitors"] else None),
            "leader_total": (scores["competitors"][0]["total"] if scores["competitors"] else None),
            "competitors_scored": len(scores["competitors"]),
        },
        "improvement": funnel,
        "budget": pos,
        "open_tasks": len(open_tasks),
        "open_tasks_by_status": dict(Counter(t.status for t in open_tasks)),
        "pending_approvals": [
            {"id": str(a.id), "title": a.title, "kind": a.kind,
             "estimated_cost_qar": float(a.estimated_cost_qar or 0),
             "age_hours": round((datetime.now(timezone.utc) - a.created_at).total_seconds() / 3600, 1)}
            for a in pending_approvals
        ],
        "data_gaps": (
            health["metrics_unavailable"]
            + ([] if scores["us"] else ["No scorecard for our own business yet."])
            + ([] if scores["competitors"] else ["No competitor has evidenced observations yet."])
        ),
    }


# ---------------------------------------------------------------------------
# 2. Plan
# ---------------------------------------------------------------------------
def plan(db: Session, business: Business, assessment: dict, *, max_tasks: int = 5) -> list[dict]:
    """Turn the assessment into assignable task proposals, ranked."""
    open_tasks = db.scalars(
        select(Task).where(
            Task.business_id == business.id,
            Task.status.in_(["queued", "running", "review", "awaiting_approval"]),
        )
    ).all()
    load: Counter = Counter()
    open_titles = set()
    for t in open_tasks:
        if t.agent_id:
            a = db.get(Agent, t.agent_id)
            if a:
                load[a.slug] += 1
        open_titles.add(t.title.strip().lower())

    proposals: list[dict] = []
    sev_weight = {"critical": 100, "high": 70, "medium": 40, "low": 15}

    # (a) health flags
    for flag in assessment["health"]["flags"]:
        owner = flag.get("owner_agent") or "ceo-brain"
        if owner not in AGENTS_BY_SLUG:
            owner = "ceo-brain"
        title = f"[{flag['area']}] {flag['statement'][:180]}"
        proposals.append(
            {
                "title": title,
                "description": (
                    f"The daily health check flagged this. Evidence: {flag['evidence']}. "
                    f"Diagnose it from our own data, quantify it in QAR, and return a "
                    f"recommendation with a verification method. Target metric: "
                    f"{flag.get('metric_key') or 'name one'}."
                ),
                "agent": owner,
                "priority": "p1" if flag["severity"] in ("critical", "high") else "p2",
                "score": sev_weight.get(flag["severity"], 20),
                "source": "health_flag",
                "payload": {"flag": flag},
                "metric_key": flag.get("metric_key"),
            }
        )

    # (b) objectives with no data or behind
    for o in assessment["objectives"]:
        if o["status"] == "no_data":
            proposals.append(
                {
                    "title": f"[data] No measurement for objective '{o['title'][:120]}'",
                    "description": (
                        f"Objective '{o['title']}' tracks `{o['metric_key']}`, which has no data. "
                        f"Establish how it will be measured, where the number comes from, and "
                        f"record the first value — or state plainly that it cannot be measured yet."
                    ),
                    "agent": "cto" if o["metric_key"] else "ceo-brain",
                    "priority": "p1",
                    "score": 65,
                    "source": "objective_no_data",
                    "payload": {"objective_id": o["id"], "metric_key": o["metric_key"]},
                    "metric_key": o["metric_key"],
                }
            )
        elif o["status"] == "behind":
            proposals.append(
                {
                    "title": f"[objective] Behind on '{o['title'][:120]}'",
                    "description": (
                        f"Progress is {o['progress_pct']}% of the way from baseline "
                        f"{o['baseline']} to target {o['target']} {o['unit'] or ''}. Identify the "
                        f"single highest-leverage intervention and what it would cost."
                    ),
                    "agent": "ceo-brain",
                    "priority": o["priority"],
                    "score": 55,
                    "source": "objective_behind",
                    "payload": {"objective_id": o["id"]},
                    "metric_key": o["metric_key"],
                }
            )

    # (c) competitive coverage
    comp = assessment["competitive"]
    if not comp["competitors_scored"]:
        proposals.append(
            {
                "title": "[strategy] No evidenced competitor observations on record",
                "description": (
                    "The competitive scorecard cannot be computed. Collect evidenced, dated "
                    "observations from public sources for each competitor, one dimension at a "
                    "time. Record data gaps rather than estimates."
                ),
                "agent": "competitor-intel",
                "priority": "p1",
                "score": 75,
                "source": "competitive_gap",
                "payload": {"dimensions": [d.key for d in competitive.DIMENSIONS]},
                "metric_key": "competitive_score",
            }
        )
    elif comp["us_total"] is not None and comp["leader_total"] and comp["leader_total"] > comp["us_total"]:
        proposals.append(
            {
                "title": f"[strategy] We score {comp['us_total']} against {comp['leader']} at {comp['leader_total']}",
                "description": (
                    "Compare dimension by dimension and open weaknesses with all ten required "
                    "fields for every evidenced gap. Do not open a weakness where either side "
                    "lacks evidence — record a data gap instead."
                ),
                "agent": "weakness-analyst",
                "priority": "p1",
                "score": 80,
                "source": "competitive_gap",
                "payload": {"our_score": comp["us_total"], "leader": comp["leader"]},
                "metric_key": "competitive_score",
            }
        )

    # (d) approved weaknesses with no experiment yet
    pend = db.scalars(
        select(Weakness).where(
            Weakness.business_id == business.id, Weakness.status.in_(["approved", "in_progress"])
        )
    ).all()
    for w in pend[:5]:
        proposals.append(
            {
                "title": f"[improve] {w.title[:150]}",
                "description": (
                    f"Capture the baseline for `{w.verification_metric or 'the stated metric'}` "
                    f"BEFORE acting, implement {w.recommended_solution}, then measure against "
                    f"{w.verification_method}."
                ),
                "agent": w.owner_agent_slug or "business-improvement",
                "priority": w.priority,
                "score": 60 + float(w.impact_score or 0) / 5,
                "source": "weakness",
                "payload": {"weakness_id": str(w.id)},
                "metric_key": w.verification_metric,
            }
        )

    # (e) stale approvals
    for a in assessment["pending_approvals"]:
        if a["age_hours"] > 72:
            proposals.append(
                {
                    "title": f"[blocked] Approval pending {a['age_hours']:.0f}h: {a['title'][:120]}",
                    "description": "Work is blocked on an owner decision. Re-state the decision, "
                                   "the cost and the cost of doing nothing, in three lines.",
                    "agent": "ceo-brain",
                    "priority": "p1",
                    "score": 70,
                    "source": "stale_approval",
                    "payload": {"approval_id": a["id"]},
                    "metric_key": None,
                }
            )

    # rank, de-duplicate, respect per-agent load
    proposals.sort(key=lambda p: -p["score"])
    chosen: list[dict] = []
    for p in proposals:
        if p["title"].strip().lower() in open_titles:
            continue
        if p["agent"] not in AGENTS_BY_SLUG:
            continue
        if load[p["agent"]] >= MAX_OPEN_TASKS_PER_AGENT:
            p["deferred_reason"] = f"{p['agent']} already has {load[p['agent']]} open tasks"
            continue
        load[p["agent"]] += 1
        chosen.append(p)
        if len(chosen) >= max_tasks:
            break
    return chosen


def dispatch(db: Session, business: Business, proposals: list[dict], *, requested_by: str = "ceo-brain") -> list[str]:
    ids: list[str] = []
    for p in proposals:
        agent = db.scalars(
            select(Agent).where(Agent.business_id == business.id, Agent.slug == p["agent"])
        ).first()
        if agent is None or not agent.enabled:
            continue
        t = Task(
            business_id=business.id,
            title=p["title"][:300],
            description=p["description"],
            department_key=agent.department_key,
            agent_id=agent.id,
            requested_by=requested_by,
            priority=p["priority"],
            payload={**p.get("payload", {}), "source": p["source"], "metric_key": p.get("metric_key")},
            status="queued",
            objective_id=uuid.UUID(p["payload"]["objective_id"]) if p.get("payload", {}).get("objective_id") else None,
        )
        db.add(t)
        db.flush()
        ids.append(str(t.id))
        events.emit(
            db, business_id=business.id, event_type="brain.assigned",
            message=f"Brain assigned '{t.title[:140]}' to {agent.name}",
            agent_slug="ceo-brain", department_key=agent.department_key, task_id=t.id,
            data={"to": agent.slug, "priority": t.priority, "source": p["source"]},
        )
    db.commit()
    return ids


# ---------------------------------------------------------------------------
# 3. Review — the quality gate
# ---------------------------------------------------------------------------
def review_task(db: Session, business: Business, task: Task) -> dict:
    """Accept or reject finished work. Deterministic, stated criteria."""
    env = (task.result or {}).get("envelope") or {}
    reasons: list[str] = []

    if not env.get("summary"):
        reasons.append("no summary")
    findings = env.get("findings") or []
    recs = env.get("recommendations") or []
    unevidenced = [f for f in findings if not (f.get("evidence") or "").strip()]
    if findings and len(unevidenced) == len(findings):
        reasons.append("every finding lacks evidence")
    unlabelled = [f for f in findings if f.get("data_quality") not in
                  {"actual", "estimate", "target", "unavailable", "seed_sample"}]
    if unlabelled:
        reasons.append(f"{len(unlabelled)} finding(s) have no data-quality label")
    if recs:
        no_metric = [r for r in recs if not (r.get("metric_key") or "").strip()]
        if len(no_metric) == len(recs):
            reasons.append("no recommendation names a metric to verify it")
    if not findings and not recs and not env.get("data_gaps") and not env.get("artifact"):
        reasons.append("no findings, recommendations, data gaps or artifact produced")

    # Did it re-propose something memory records as failed?
    failed_learnings = [
        p for p in prior_learnings(db, business.id, limit=40) if p["verdict"] == "failure"
    ]
    repeats = []
    for r in recs:
        action = (r.get("action") or "").lower()
        for fl in failed_learnings:
            h = (fl["hypothesis"] or "").lower()
            if h and len(h) > 25 and (h[:40] in action or action[:40] in h):
                repeats.append({"action": r.get("action"), "prior": fl["hypothesis"]})
    if repeats:
        reasons.append(f"{len(repeats)} recommendation(s) repeat a previously failed action")

    simulated = bool((task.result or {}).get("envelope") and
                     ((task.result or {}).get("effects") is not None) and
                     (task.result or {}).get("envelope", {}).get("confidence") == 0.0 and
                     any("No AI provider key is configured" in g for g in (env.get("data_gaps") or [])))

    accepted = not reasons
    task.status = "completed" if accepted else "review"
    if accepted and simulated:
        note = (
            "Accepted with no analysis: this ran on the offline deterministic engine, so the "
            "computed results stand but no reasoning was generated. Configure an AI provider "
            "key to get analysis on this task."
        )
    elif accepted:
        note = "Accepted by ceo-brain review."
    else:
        note = "Rejected by ceo-brain review: " + "; ".join(reasons)
    task.review_notes = note
    task.progress = 100 if accepted else 60
    if accepted:
        task.finished_at = task.finished_at or datetime.now(timezone.utc)
    events.emit(
        db, business_id=business.id,
        event_type="brain.reviewed" if accepted else "brain.rejected",
        message=f"Brain {'accepted' if accepted else 'rejected'} '{task.title[:140]}'"
                + ("" if accepted else f": {reasons[0]}"),
        level="info" if accepted else "warn",
        agent_slug="ceo-brain", task_id=task.id,
        data={"accepted": accepted, "reasons": reasons, "repeats": repeats,
              "no_analysis": simulated},
    )
    db.commit()
    return {
        "task_id": str(task.id), "accepted": accepted, "reasons": reasons,
        "repeats": repeats, "no_analysis": simulated,
    }


def review_pending(db: Session, business: Business, *, limit: int = 20) -> list[dict]:
    rows = db.scalars(
        select(Task).where(Task.business_id == business.id, Task.status == "review").limit(limit)
    ).all()
    return [review_task(db, business, t) for t in rows]


# ---------------------------------------------------------------------------
# 4. Conflict detection
# ---------------------------------------------------------------------------
def detect_conflicts(db: Session, business: Business, *, days: int = 7) -> list[dict]:
    """Find departments recommending opposite directions on the same metric."""
    since = datetime.now(timezone.utc) - timedelta(days=days)
    runs = db.scalars(
        select(AgentRun).where(
            AgentRun.business_id == business.id,
            AgentRun.status == "completed",
            AgentRun.created_at >= since,
        )
    ).all()
    by_metric: dict[str, list[dict]] = defaultdict(list)
    for r in runs:
        agent = db.get(Agent, r.agent_id)
        for rec in ((r.output or {}).get("recommendations") or []):
            key = (rec.get("metric_key") or "").strip()
            if not key:
                continue
            by_metric[key].append(
                {
                    "agent": agent.slug if agent else "unknown",
                    "department": agent.department_key if agent else None,
                    "action": rec.get("action"),
                    "cost_qar": rec.get("cost_qar", 0),
                    "priority": rec.get("priority"),
                }
            )
    conflicts = []
    INCREASE = ("increase", "raise", "spend more", "discount", "expand", "add", "launch")
    DECREASE = ("reduce", "cut", "lower", "stop", "pause", "remove", "delay")
    for key, recs in by_metric.items():
        ups = [r for r in recs if any(w in (r["action"] or "").lower() for w in INCREASE)]
        downs = [r for r in recs if any(w in (r["action"] or "").lower() for w in DECREASE)]
        depts = {r["department"] for r in ups} | {r["department"] for r in downs}
        if ups and downs and len(depts) > 1:
            conflicts.append(
                {
                    "metric_key": key,
                    "increase_side": ups[:4],
                    "decrease_side": downs[:4],
                    "departments": sorted(d for d in depts if d),
                    "total_cost_at_stake_qar": round(
                        sum(float(r["cost_qar"] or 0) for r in ups + downs), 2
                    ),
                    "resolution_required_by": "ceo-brain",
                }
            )
    return conflicts


# ---------------------------------------------------------------------------
# 5. Verify — did it actually work?
# ---------------------------------------------------------------------------
def verify_improvements(db: Session, business: Business, *, min_days: int = 7) -> list[dict]:
    rows = db.scalars(
        select(Experiment).where(
            Experiment.business_id == business.id, Experiment.verdict == "pending"
        )
    ).all()
    out = []
    now = datetime.now(timezone.utc)
    for e in rows:
        started = e.started_at or e.created_at
        age_days = (now - started).total_seconds() / 86400
        if not e.metric_key:
            out.append({"experiment_id": str(e.id), "verdict": "pending",
                        "reason": "no verification metric recorded"})
            continue
        if age_days < min_days:
            out.append({"experiment_id": str(e.id), "verdict": "pending",
                        "reason": f"only {age_days:.1f} days since start; need {min_days}"})
            continue
        baseline_val = (e.baseline or {}).get("value")
        s = metric_series(db, business.id, e.metric_key, days=max(30, int(age_days) + 7))
        current = s["latest"]["value"] if s["latest"] else None
        if baseline_val is None or current is None:
            e.verdict = "inconclusive"
            e.learning = (
                (e.learning or "")
                + f" Verified as inconclusive: baseline={baseline_val}, current={current}. "
                  f"A missing measurement cannot be read as a success."
            ).strip()
            e.ended_at = now
            out.append({"experiment_id": str(e.id), "verdict": "inconclusive",
                        "reason": "baseline or current value missing"})
            continue
        change = current - float(baseline_val)
        pct = (100 * change / abs(float(baseline_val))) if float(baseline_val) else None
        improved = change > 0
        kpi = next(
            (k for a in AGENTS_BY_SLUG.values() for k in a.kpis if k["key"] == e.metric_key), None
        )
        if kpi and kpi["direction"] == "down":
            improved = change < 0
        material = pct is not None and abs(pct) >= 2.0
        verdict = "success" if (improved and material) else "failure" if (not improved and material) else "inconclusive"
        e.verdict = verdict
        e.result = {
            **(e.result or {}),
            "baseline_value": float(baseline_val),
            "current_value": current,
            "change": round(change, 4),
            "change_pct": round(pct, 2) if pct is not None else None,
            "materiality_threshold_pct": 2.0,
            "direction_expected": (kpi["direction"] if kpi else "up"),
            "measured_at": now.isoformat(),
            "window_days": round(age_days, 1),
        }
        e.learning = (e.learning or "") or (
            f"`{e.metric_key}` moved {round(pct or 0, 1)}% over {round(age_days)} days after: "
            f"{e.action_taken or e.hypothesis}. Verdict: {verdict}."
        )
        e.ended_at = now
        if e.weakness_id:
            w = db.get(Weakness, e.weakness_id)
            if w:
                w.status = "verified" if verdict == "success" else "failed" if verdict == "failure" else "measured"
        events.emit(
            db, business_id=business.id, event_type="improvement.verified",
            message=f"Improvement verdict '{verdict}' on `{e.metric_key}` "
                    f"({round(pct or 0, 1)}% over {round(age_days)} days)",
            level="info" if verdict == "success" else "warn",
            agent_slug="business-improvement",
            data={"experiment_id": str(e.id), "verdict": verdict},
        )
        out.append({"experiment_id": str(e.id), "verdict": verdict,
                    "change_pct": round(pct, 2) if pct is not None else None})
    db.commit()
    return out


# ---------------------------------------------------------------------------
# 6. Report
# ---------------------------------------------------------------------------
def executive_report(db: Session, business: Business, *, kind: str = "daily") -> dict:
    a = assess(db, business)
    conflicts = detect_conflicts(db, business)
    spend = budget.spend_breakdown(db, business.id, days=30 if kind != "daily" else 1)
    agents = db.scalars(select(Agent).where(Agent.business_id == business.id)).all()
    worked = [x for x in agents if (x.runs_total or 0) > 0]
    accepted_tasks = db.scalars(
        select(Task).where(Task.business_id == business.id, Task.status == "completed")
    ).all()

    lines: list[str] = []
    L = lines.append
    L(f"# {business.name} — {kind} executive report")
    L("")
    L(f"Generated {a['assessed_at']} · currency {business.currency} · market {business.market}")
    L("")
    L("## The three things that matter")
    top = a["health"]["flags"][:3]
    if top:
        for i, fl in enumerate(top, 1):
            L(f"{i}. **[{fl['severity']}] {fl['area']}** — {fl['statement']} "
              f"(owner: `{fl['owner_agent']}`, evidence: {fl['evidence']})")
    else:
        L("No flags raised by the health check. That is either good news or a sign we are "
          "not measuring enough — see data gaps below.")
    L("")
    L("## Objectives")
    if a["objectives"]:
        L("| Objective | Metric | Baseline | Current | Target | Progress | Status |")
        L("|---|---|---|---|---|---|---|")
        for o in a["objectives"]:
            L(f"| {o['title']} | `{o['metric_key'] or '—'}` | {o['baseline']} | "
              f"{o['current'] if o['current'] is not None else 'no data'} | {o['target']} | "
              f"{o['progress_pct'] if o['progress_pct'] is not None else '—'}% | {o['status']} |")
    else:
        L("No objectives are recorded. The Brain cannot prioritise without them.")
    L("")
    L("## Competitive position")
    c = a["competitive"]
    if c["us_total"] is not None:
        L(f"- Our score: **{c['us_total']}/100** at {c['us_coverage']}% evidence coverage.")
        if c["leader"]:
            L(f"- Best-scoring competitor on record: **{c['leader']}** at {c['leader_total']}/100.")
        L("- Read the coverage figure beside every score: a total computed from three "
          "dimensions is not comparable to one computed from thirteen.")
    else:
        L("- No scorecard yet: we have no evidenced observations of our own position.")
    L("")
    L("## Improvement loop")
    f = a["improvement"]
    L(f"- Weaknesses: {f['weaknesses_total']} ({f['weaknesses_by_status'] or 'none'})")
    L(f"- Experiments: {f['experiments_total']} — verified improvements **{f['verified_improvements']}**, "
      f"failures {f['failed_attempts']}, inconclusive {f['inconclusive']}")
    L(f"- Tasks: {f['tasks_total']} ({f['tasks_by_status'] or 'none'})")
    L("")
    L("## AI operating cost")
    L(f"- Spend in window: **{spend['total_qar']:.2f} {business.currency}** over {spend['rows']} charge(s)")
    L(f"- Estimated-rate share: {spend['estimated_share'] * 100:.0f}% "
      f"(rows costed with unverified provider rates)")
    L(f"- Budget: {a['budget']['daily_spent']:.2f}/{a['budget']['daily_limit']:.2f} today, "
      f"{a['budget']['monthly_spent']:.2f}/{a['budget']['monthly_limit']:.2f} this month")
    L(f"- Cost per completed task: "
      f"{(spend['total_qar'] / len(accepted_tasks)):.4f}" if accepted_tasks else "- Cost per completed task: n/a")
    L("")
    L("## Workforce")
    L(f"- {len(agents)} agents configured, {len(worked)} have run at least once")
    busiest = sorted(worked, key=lambda x: -(x.runs_total or 0))[:5]
    for x in busiest:
        fail_rate = round(100 * (x.runs_failed or 0) / (x.runs_total or 1), 1)
        L(f"  - `{x.slug}`: {x.runs_total} run(s), {fail_rate}% failed, "
          f"{float(x.cost_total_qar or 0):.4f} {business.currency}")
    if conflicts:
        L("")
        L("## Conflicts needing your decision")
        for cf in conflicts:
            L(f"- `{cf['metric_key']}`: {', '.join(cf['departments'])} disagree; "
              f"{cf['total_cost_at_stake_qar']:.2f} {business.currency} at stake")
    if a["pending_approvals"]:
        L("")
        L("## Waiting on you")
        for ap in a["pending_approvals"]:
            L(f"- [{ap['kind']}] {ap['title']} — {ap['estimated_cost_qar']:.2f} "
              f"{business.currency}, pending {ap['age_hours']:.0f}h")
    if a["data_gaps"]:
        L("")
        L("## Data gaps (what we could not answer)")
        for g in a["data_gaps"][:12]:
            L(f"- {g}")
    L("")
    L("---")
    L("Every figure above is computed from this business's own records. Figures derived "
      "from demonstration data are labelled `seed_sample` at source and are not real "
      "trading results.")

    body = "\n".join(lines)
    summary = (
        f"{len(a['health']['flags'])} flag(s), {f['verified_improvements']} verified improvement(s), "
        f"{len(a['pending_approvals'])} approval(s) waiting, "
        f"{spend['total_qar']:.2f} {business.currency} AI spend in window."
    )
    report = Report(
        business_id=business.id,
        kind=kind,
        title=f"{business.name} — {kind} executive report",
        period_start=datetime.now(timezone.utc) - timedelta(days={"daily": 1, "weekly": 7, "monthly": 30}.get(kind, 1)),
        period_end=datetime.now(timezone.utc),
        summary=summary,
        body_md=body,
        data={"assessment": a, "conflicts": conflicts, "spend": spend},
        generated_by="ceo-brain",
    )
    db.add(report)
    db.commit()
    events.emit(
        db, business_id=business.id, event_type="report.published",
        message=f"{kind.title()} executive report published: {summary}",
        agent_slug="ceo-brain", data={"report_id": str(report.id)},
    )
    db.commit()
    return {"report_id": str(report.id), "kind": kind, "summary": summary, "body_md": body,
            "data": report.data}
