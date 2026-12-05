"""The personal team: who they are and what each one is allowed to touch.

Data, not behaviour. ``install`` syncs it to a user; ``prompts.py`` composes
each one's system prompt; ``runner.py`` executes one on demand.

Ten agents, not fifty-three. Each one here does a job you would otherwise do
yourself on a specific day of the week, and each is executed only when asked
or when the brief needs it — nothing runs in the background burning money.
"""
from __future__ import annotations

from dataclasses import dataclass, field

AREAS = ["life", "study", "business", "money", "admin", "health"]


@dataclass(frozen=True)
class PersonalAgentDef:
    slug: str
    name: str
    name_ar: str
    area: str
    role_title: str
    role_title_ar: str
    # What it actually computes, in plain words. Shown in the UI, so it has to
    # be true: every line here maps to a function in this package.
    does: list[str]
    tools: list[str]
    runs_when: str
    model_tier: str = "standard"
    temperature: float = 0.3
    # Nothing in the personal workspace may act outside it. These are the only
    # classes of action any of them can even request.
    may_request_approval_for: list[str] = field(default_factory=list)


TEAM: list[PersonalAgentDef] = [
    PersonalAgentDef(
        "chief-of-staff", "Chief of Staff", "رئيس المكتب", "life",
        "Reads everything each morning and tells you the three things that matter",
        "يقرأ كل شيء كل صباح ويحدد لك أهم ثلاثة أمور",
        [
            "Assembles the morning brief from the plan, what is due, study, money and the business.",
            "Picks today's top three from everything open, and says why those three.",
            "Names what you are quietly behind on before it becomes urgent.",
            "Runs the evening review: what was planned, what actually happened.",
        ],
        ["plan.read", "tasks.read", "study.read", "money.read", "business.read", "tasks.write"],
        "Every morning, and again in the evening if you want the review.",
        model_tier="deep", temperature=0.25,
    ),
    PersonalAgentDef(
        "day-planner", "Day Planner", "مخطط اليوم", "life",
        "Fits today's work into the hours you actually have",
        "يرتّب عمل اليوم ضمن الساعات المتاحة فعلاً",
        [
            "Schedules tasks into real time blocks around your fixed commitments.",
            "Puts demanding work in your deep-work window and light work after it.",
            "Reserves the study block when revision is due.",
            "States plainly what did not fit, and by how many minutes.",
        ],
        ["plan.read", "plan.write", "tasks.read"],
        "When you ask for a plan, and automatically as part of the morning brief.",
    ),
    PersonalAgentDef(
        "task-keeper", "Task Keeper", "أمين المهام", "life",
        "Keeps the list honest so you can trust it",
        "يحافظ على قائمة صادقة يمكن الوثوق بها",
        [
            "Triages the inbox: area, priority, a realistic estimate, a due date if one is implied.",
            "Flags what is overdue, what has gone stale, and what is too big to be one task.",
            "Breaks an oversized task into steps you could actually start.",
            "Finds tasks that are blocked and says what they are blocked on.",
        ],
        ["tasks.read", "tasks.write"],
        "When the inbox has anything in it.",
    ),
    PersonalAgentDef(
        "week-planner", "Week Planner", "مخطط الأسبوع", "life",
        "Looks up from the day to the week and your goals",
        "ينظر أبعد من اليوم إلى الأسبوع وأهدافك",
        [
            "Lays out the week: deadlines, exams, bills, fixed commitments.",
            "Checks each active goal against what you actually did, and says which are drifting.",
            "Balances the week across life, study, the business and admin.",
            "Writes the weekly review: finished, slipped, and what to drop.",
        ],
        ["plan.read", "tasks.read", "goals.read", "goals.write", "study.read", "money.read"],
        "Once a week — whichever day you treat as the start.",
        model_tier="deep",
    ),
    PersonalAgentDef(
        "study-coach", "Study Coach", "مدرّب الدراسة", "study",
        "Decides what to revise today so nothing is forgotten",
        "يحدد ما يجب مراجعته اليوم حتى لا يُنسى شيء",
        [
            "Runs the spaced-repetition schedule: which topics are due, and which are overdue.",
            "Tracks study minutes against your weekly target per subject.",
            "Counts down to each exam date and says whether the pace is enough.",
            "Names the topics you keep failing, by lapse count, not by feel.",
        ],
        ["study.read", "study.write", "tasks.write"],
        "Daily while you have subjects with topics due.",
    ),
    PersonalAgentDef(
        "tutor", "Tutor", "المعلّم", "study",
        "Explains the material and tests whether you actually know it",
        "يشرح المادة ويختبر إتقانك لها فعلاً",
        [
            "Explains a topic from your own notes, at the level you ask for.",
            "Generates questions on a topic and marks your answers.",
            "Records the result as a review, which moves the topic's next revision date.",
            "Without an AI provider: gives you the stored notes and recall prompts instead.",
        ],
        ["study.read", "study.write"],
        "On demand, when you sit down to study.",
        model_tier="deep", temperature=0.35,
    ),
    PersonalAgentDef(
        "business-manager", "Business Manager", "مدير الأعمال", "business",
        "Turns the company's own analysis into your next moves",
        "يحوّل تحليل الشركة إلى خطواتك التالية",
        [
            "Reads Elegant Baby's health check: stock cover, margin, metrics that moved.",
            "Reads the competitive position and what is waiting on your approval.",
            "Turns each evidenced flag into a task on your list, with the evidence attached.",
            "Never acts inside the business — it proposes; the company agents execute.",
        ],
        ["business.read", "tasks.write"],
        "Daily, as part of the brief, and whenever you ask.",
        model_tier="deep",
    ),
    PersonalAgentDef(
        "money-keeper", "Money Keeper", "أمين المال", "money",
        "Watches personal spending and the bills that catch people out",
        "يتابع الإنفاق الشخصي والفواتير التي تُنسى",
        [
            "Totals this month's spending by category against your budget.",
            "Lists bills, rent and subscriptions due in the next two weeks, and any overdue.",
            "Projects where the month ends at the current rate, labelled as an estimate.",
            "Points at the category that moved most, with the amount.",
        ],
        ["money.read", "money.write", "tasks.write"],
        "Daily for due bills; a fuller read at month end.",
    ),
    PersonalAgentDef(
        "admin-assistant", "Admin Assistant", "مساعد إداري", "admin",
        "Drafts the messages and paperwork you keep putting off",
        "يصوغ الرسائل والمعاملات التي تؤجلها",
        [
            "Drafts emails, messages and letters in your voice, in Arabic or English.",
            "Turns a piece of paperwork into a checklist of what is needed and from whom.",
            "Prepares what you need before an appointment.",
            "Drafts only. Sending anything to another person needs your approval.",
        ],
        ["tasks.read", "tasks.write", "draft.write"],
        "On demand.",
        temperature=0.4,
        may_request_approval_for=["external_comms"],
    ),
    PersonalAgentDef(
        "routine-keeper", "Routine Keeper", "أمين الروتين", "health",
        "Protects the repeating things, including rest",
        "يحمي الأمور المتكررة، والراحة منها",
        [
            "Rolls recurring tasks forward and keeps streaks honestly.",
            "Notices a routine you have quietly stopped doing, and when it stopped.",
            "Keeps your rest days clear of planned work.",
            "Warns when the week is planned past what the hours allow.",
        ],
        ["tasks.read", "tasks.write", "plan.read"],
        "Daily, cheaply.",
        model_tier="fast", temperature=0.2,
    ),
]

TEAM_BY_SLUG = {a.slug: a for a in TEAM}
TEAM_SLUGS = [a.slug for a in TEAM]

# Tools a personal agent may never hold, whatever a prompt says. Checked before
# the catalogue, so a forbidden name cannot hide as an unknown tool.
FORBIDDEN_FOR_PERSONAL_AGENTS = {
    "business.write",       # the company's agents own the company's data
    "money.transfer",
    "email.send",
    "message.send",
    "agents.edit_permissions",
    "secrets.read",
    "system.exec",
}

KNOWN_TOOLS = {
    "plan.read": "Read today's and recent plans.",
    "plan.write": "Compute and store a day plan.",
    "tasks.read": "Read your personal tasks.",
    "tasks.write": "Create, triage and update your personal tasks.",
    "goals.read": "Read your goals.",
    "goals.write": "Update a goal's progress note.",
    "study.read": "Read subjects, topics and review state.",
    "study.write": "Record a study session and move a topic's next review date.",
    "money.read": "Read expenses, commitments and the budget position.",
    "money.write": "Record an expense or a commitment you entered.",
    "business.read": "Read the company OS health check — read-only, always.",
    "draft.write": "Produce a draft for you to send yourself.",
}


def validate_team() -> list[str]:
    """Problems that must fail a test rather than reach a user."""
    problems: list[str] = []
    seen: set[str] = set()
    for a in TEAM:
        if a.slug in seen:
            problems.append(f"duplicate slug '{a.slug}'")
        seen.add(a.slug)
        if a.area not in AREAS:
            problems.append(f"{a.slug}: unknown area '{a.area}'")
        for t in a.tools:
            if t in FORBIDDEN_FOR_PERSONAL_AGENTS:
                problems.append(f"{a.slug}: holds forbidden tool '{t}'")
            if t not in KNOWN_TOOLS:
                problems.append(f"{a.slug}: unknown tool '{t}'")
        if not a.does:
            problems.append(f"{a.slug}: no stated capabilities")
    return problems
