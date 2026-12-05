"""The authoritative tool registry.

Every tool an agent may call is declared here with its risk class. The agent
loader refuses to start if any agent references a tool that is not in this
registry (see tests/test_catalog.py), and the runtime refuses to execute a
tool the calling agent does not hold.

risk:
  safe      - read-only, no money, no outside world
  write     - mutates our own database
  money     - spends real money or paid credits -> ALWAYS needs an approval
  outbound  - reaches the public internet or a customer -> needs an approval
              unless it is a read-only fetch of a public page
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ToolSpec:
    name: str
    risk: str
    summary: str
    approval_kind: str | None = None
    implemented: bool = True


TOOLS: dict[str, ToolSpec] = {
    t.name: t
    for t in [
        # --- memory / knowledge -----------------------------------------
        ToolSpec("memory.search", "safe", "Retrieve business knowledge with citations"),
        ToolSpec("memory.write", "write", "Persist a durable finding into business memory"),
        # --- business data ----------------------------------------------
        ToolSpec("metrics.read", "safe", "Read business metrics with their data-quality flag"),
        ToolSpec("metrics.write", "write", "Record a metric observation"),
        ToolSpec("products.read", "safe", "Read the product catalogue and stock levels"),
        ToolSpec("products.write", "write", "Update product catalogue fields (not price)"),
        ToolSpec("finance.read", "safe", "Read spend ledger, budgets and financial metrics"),
        ToolSpec("campaigns.read", "safe", "Read campaigns and their performance"),
        ToolSpec("campaigns.write", "write", "Create or amend a campaign plan (not launch)"),
        # --- competitive intelligence -----------------------------------
        ToolSpec("competitors.read", "safe", "Read competitors, observations and scorecards"),
        ToolSpec("competitors.observe", "write", "Record an evidenced competitor observation"),
        ToolSpec("competitors.score", "write", "Recompute the competitive scorecard"),
        ToolSpec("weakness.create", "write", "Open a business weakness with evidence"),
        ToolSpec("experiment.record", "write", "Record an experiment result and its learning"),
        # --- work management --------------------------------------------
        ToolSpec("tasks.create", "write", "Create a task"),
        ToolSpec("tasks.update", "write", "Update a task you own"),
        ToolSpec("tasks.delegate", "write", "Hand a task to another agent"),
        ToolSpec("report.write", "write", "Publish an executive report"),
        ToolSpec("approvals.request", "write", "Ask the owner to approve an action"),
        # --- content ----------------------------------------------------
        ToolSpec("content.draft", "write", "Write copy, captions, scripts, storyboards"),
        ToolSpec("content.generate_image", "money", "Generate an image", "generation_credits", False),
        ToolSpec("content.generate_video", "money", "Generate a video", "generation_credits", False),
        ToolSpec("content.publish", "outbound", "Publish to a social channel", "publish", False),
        # --- outbound ---------------------------------------------------
        ToolSpec("web.research", "outbound", "Fetch a public web page for evidence", None, False),
        ToolSpec("ads.manage", "money", "Create or change a paid ad", "ads", False),
        ToolSpec("pricing.change", "money", "Change a product's selling price", "price_change", False),
        ToolSpec("email.send", "outbound", "Send a customer or supplier email", "external_comms", False),
        # --- engineering ------------------------------------------------
        ToolSpec("integrations.read", "safe", "Read integration status (never secrets)"),
        ToolSpec("code.propose", "write", "Propose a code change as a reviewable patch"),
        ToolSpec("security.scan", "safe", "Run the configuration + permission security scan"),
        ToolSpec("tests.run", "safe", "Run the automated test suite and report"),
    ]
}

#: Tools no agent may ever hold, whatever its configuration says.
FORBIDDEN_FOR_AGENTS = {
    "permissions.grant",
    "agents.edit_own_permissions",
    "code.deploy",
    "secrets.read",
    "db.drop",
}


def tool(name: str) -> ToolSpec:
    try:
        return TOOLS[name]
    except KeyError:  # pragma: no cover - guarded by tests
        raise KeyError(f"unknown tool '{name}'")


def unimplemented() -> list[str]:
    return sorted(n for n, t in TOOLS.items() if not t.implemented)
