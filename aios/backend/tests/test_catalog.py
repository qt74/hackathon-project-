"""The organisation chart is the product. These tests guard its shape."""
from __future__ import annotations

import pathlib

from app.agents.catalog import (
    AGENTS,
    AGENTS_BY_DEPT,
    AGENTS_BY_SLUG,
    DEPARTMENT_KEYS,
    DEPARTMENTS,
    EXPECTED_HEADCOUNT,
)
from app.agents.contract import validate_envelope
from app.agents.prompts import build_system_prompt, missing_prompt_files
from app.agents.tools_spec import FORBIDDEN_FOR_AGENTS, TOOLS


def test_fifty_three_agents():
    assert len(AGENTS) == 53


def test_headcount_per_department():
    for dept, expected in EXPECTED_HEADCOUNT.items():
        assert len(AGENTS_BY_DEPT[dept]) == expected, dept
    assert sum(EXPECTED_HEADCOUNT.values()) == 53


def test_slugs_unique_and_departments_valid():
    assert len(AGENTS_BY_SLUG) == len(AGENTS)
    assert len(DEPARTMENTS) == 7
    for a in AGENTS:
        assert a.department in DEPARTMENT_KEYS, a.slug


def test_reporting_lines_resolve():
    for a in AGENTS:
        if a.reports_to:
            assert a.reports_to in AGENTS_BY_SLUG, a.slug
    # Exactly one agent reports to nobody: the Brain.
    roots = [a.slug for a in AGENTS if not a.reports_to]
    assert roots == ["ceo-brain"]


def test_no_reporting_cycles():
    for a in AGENTS:
        seen, cur = set(), a
        while cur.reports_to:
            assert cur.slug not in seen, f"cycle at {a.slug}"
            seen.add(cur.slug)
            cur = AGENTS_BY_SLUG[cur.reports_to]


def test_every_tool_is_registered_and_none_forbidden():
    for a in AGENTS:
        assert a.tools, a.slug
        for t in a.tools:
            assert t in TOOLS, f"{a.slug} -> {t}"
            assert t not in FORBIDDEN_FOR_AGENTS, f"{a.slug} -> {t}"


def test_every_agent_has_a_prompt_file_and_kpis():
    assert missing_prompt_files([a.slug for a in AGENTS]) == []
    for a in AGENTS:
        assert a.kpis, a.slug
        assert a.responsibilities, a.slug


def test_prompt_files_have_no_orphans():
    d = pathlib.Path("app/agents/prompts")
    have = {p.stem for p in d.glob("*.md")}
    assert have == {a.slug for a in AGENTS}


def test_system_prompts_carry_the_house_rules_and_contract():
    for a in AGENTS:
        p = build_system_prompt(a)
        assert "Never fabricate" in p, a.slug
        assert "The owner decides anything irreversible" in p, a.slug
        assert "Output format — strict" in p, a.slug
        assert f"Agent slug: `{a.slug}`" in p
        assert len(p) > 3000, a.slug


def test_money_tools_only_held_by_agents_that_can_request_approval():
    money = {n for n, t in TOOLS.items() if t.risk in ("money", "outbound")}
    for a in AGENTS:
        held = set(a.tools) & money
        # web.research is a read-only public fetch and does not need approval.
        held.discard("web.research")
        if held:
            assert "approvals.request" in a.tools, f"{a.slug} holds {held} but cannot request"


def test_envelope_contract_is_shared_by_every_agent():
    env, problems = validate_envelope({"summary": "x"})
    assert not problems
    assert set(env) >= {
        "summary", "findings", "recommendations", "approval_requests", "delegations",
        "metrics_observed", "data_gaps", "artifact", "confidence",
    }
