import { buildPlan, findConflicts } from './planner.js';
import { triageInbox, classify } from './triage.js';
import { costReport, budgetReport, integrationHealth, securityReview, qaReview, morningBrief, makeSchedule } from './reports.js';
import { discoverSkills } from './discover.js';
import { syncGmail } from '../connectors/gmail.js';
import { syncCalendar } from '../connectors/gcal.js';
import { syncOutlookMail, syncOutlookCalendar } from '../connectors/outlook.js';
import { noteResult } from '../connectors/poller.js';
import { providersOfKind } from '../connectors/providers.js';

const SYNCERS = {
  gmail: syncGmail, google_calendar: syncCalendar,
  outlook: syncOutlookMail, outlook_calendar: syncOutlookCalendar,
};
const connectedOfKind = (kind) => {
  const ids = providersOfKind(kind);
  return db.prepare(`SELECT id FROM integrations WHERE status='connected'
    AND id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((r) => r.id);
};

/** Sync every connected provider of a kind, or just the one asked for. */
async function runSync(kind, args = {}) {
  const wanted = args.provider ? [args.provider] : connectedOfKind(kind);
  if (!wanted.length) {
    return { ok: false, error: `no_${kind}_account_connected`,
      detail: 'Connect one in the Integration Centre first. Nothing was synced and nothing was guessed.' };
  }
  const providers = {};
  for (const p of wanted) {
    const out = await SYNCERS[p]({ force: Boolean(args.force) });
    providers[p] = out;
    noteResult(p, (out.new_messages || 0) + (out.updated || 0) + (out.removed || 0));
  }
  return { ok: Object.values(providers).some((r) => r.ok), kind, providers };
}
import { db } from '../db.js';
import { local } from '../time.js';

/**
 * A skill is either deterministic (plain code, zero tokens, always available)
 * or model-backed (a prompt builder; the router decides which tier runs it).
 */
export const SKILLS = {
  // ---- zero-token -----------------------------------------------------------
  plan_day: { deterministic: true, state: 'analyzing', label: { en: 'Building the plan', ar: 'بناء الخطة' },
    run: (t) => buildPlan({ day: t.args?.day }) },
  detect_conflicts: { deterministic: true, state: 'analyzing', label: { en: 'Checking the calendar', ar: 'فحص التقويم' },
    run: (t) => ({ conflicts: findConflicts(db.prepare('SELECT * FROM calendar WHERE day = ?').all(t.args?.day || local().day)) }) },
  email_triage: { deterministic: true, state: 'analyzing', label: { en: 'Sorting the inbox', ar: 'فرز البريد' },
    run: () => triageInbox() },
  cost_report: { deterministic: true, state: 'analyzing', label: { en: 'Reading the ledger', ar: 'قراءة الدفتر' },
    run: () => costReport() },
  budget_report: { deterministic: true, state: 'analyzing', label: { en: 'Adding up the budget', ar: 'حساب الموازنة' },
    run: () => budgetReport() },
  integration_health: { deterministic: true, state: 'analyzing', label: { en: 'Checking connections', ar: 'فحص التكاملات' },
    run: () => integrationHealth() },
  security_review: { deterministic: true, state: 'analyzing', label: { en: 'Security review', ar: 'مراجعة أمنية' },
    run: () => securityReview() },
  qa_review: { deterministic: true, state: 'analyzing', label: { en: 'Reviewing the work', ar: 'مراجعة العمل' },
    run: (t) => qaReview({ task_id: t.args?.task_id }) },
  morning_brief: { deterministic: true, state: 'collaborating', label: { en: 'Preparing the brief', ar: 'إعداد الموجز' },
    run: (t) => morningBrief({ lang: t.lang }) },
  make_schedule: { deterministic: true, state: 'working', label: { en: 'Setting the schedule', ar: 'ضبط الجدولة' },
    run: (t) => makeSchedule(t.args || {}) },
  reminder: { deterministic: true, state: 'working', label: { en: 'Setting a reminder', ar: 'ضبط تذكير' },
    run: (t) => {
      const { title, day = local().day, at } = t.args || {};
      if (!title || !at) return { ok: false, error: 'need_title_and_time' };
      const min = Number(String(at).split(':')[0]) * 60 + Number(String(at).split(':')[1] || 0);
      const id = 'rem_' + Math.random().toString(36).slice(2, 8);
      db.prepare(`INSERT INTO calendar (id,title,kind,day,start_min,end_min,fixed,source)
        VALUES (?,?,'event',?,?,?,1,'assistant')`).run(id, title, day, min, min + 15);
      return { ok: true, id, day, at };
    } },
  email_sync: { deterministic: true, state: 'working', network: true, label: { en: 'Checking mail', ar: 'فحص البريد' },
    run: (t) => runSync('mail', t.args) },
  calendar_sync: { deterministic: true, state: 'working', network: true, label: { en: 'Checking the calendar', ar: 'فحص التقويم' },
    run: (t) => runSync('calendar', t.args) },
  discover_skills: { deterministic: true, state: 'researching', network: true, label: { en: 'Searching GitHub', ar: 'البحث في GitHub' },
    run: (t) => discoverSkills({ query: t.args?.query || t.brief || 'claude mcp server', limit: t.args?.limit || 8 }) },

  // ---- model-backed ---------------------------------------------------------
  answer: { state: 'working', label: { en: 'Thinking it through', ar: 'التفكير في الأمر' },
    system: 'Answer the owner directly. Lead with the answer. Say what you are unsure about. No preamble, no flattery, no restating the question. Keep it under 180 words unless the question needs more.' },
  summarise: { state: 'reading', label: { en: 'Reading', ar: 'القراءة' },
    system: 'Summarise the material below. Facts only, in the order that matters to the reader. Mark anything uncertain. Under 120 words.' },
  draft_reply: { state: 'working', label: { en: 'Drafting a reply', ar: 'صياغة رد' },
    system: 'Draft a reply in the owner\'s voice: plain, courteous, short. Output only the reply body. It will be reviewed before anything is sent — do not claim it was sent.' },
  compare: { state: 'analyzing', label: { en: 'Comparing options', ar: 'مقارنة الخيارات' },
    system: 'Compare the options on the criteria that decide the outcome. Give a table-like list, then one recommendation and the main risk of taking it. Do not pad.' },
  research: { state: 'researching', label: { en: 'Researching', ar: 'البحث' },
    system: 'Answer only from the sources provided in the message. Cite each claim with its URL. If the sources do not settle the question, say exactly what is missing. Never fill a gap from memory.' },
  study_plan: { state: 'working', label: { en: 'Planning study', ar: 'تخطيط الدراسة' },
    system: 'Build a realistic revision plan: sessions of 50 minutes with breaks, hardest material earliest, a review pass before the exam. Teach, never produce work to be submitted as the owner\'s own.' },
  creative_brief: { state: 'designing', label: { en: 'Writing the brief', ar: 'كتابة الموجز' },
    system: 'Write a creative brief: objective, audience, message, format and sizes, art direction in concrete terms, and the exact generation prompt. No mood-board waffle.' },
  delegate: { state: 'collaborating', label: { en: 'Splitting the work', ar: 'تقسيم العمل' },
    system: 'Split the request into at most 4 steps. Reply with JSON only: {"steps":[{"employee_id":"...","skill":"...","title":"...","brief":"..."}]}. Use only the employee ids and skills listed in the message. Fewer steps is better; one step is normal.' },
};

export const DETERMINISTIC = Object.entries(SKILLS).filter(([, s]) => s.deterministic).map(([k]) => k);

// Zero-token dispatcher: which employee and skill a free-text request belongs
// to. Used by the chat box so that asking a question costs nothing to route.
const DISPATCH = [
  [/(?<![\p{L}])(spend|cost|token|budget usage|how much.*(ai|api)|تكلفة|رموز)(?![\p{L}])/iu, 'cost_manager', 'cost_report'],
  [/(?<![\p{L}])(expense|subscription|budget|invoice|riyal|qar|مصروف|اشتراك|موازنة)(?![\p{L}])/iu, 'finance_organizer', 'budget_report'],
  [/(?<![\p{L}])(sync|refresh|fetch)(?![\p{L}])[^\n]{0,20}(mail|gmail|inbox)/iu, 'email_manager', 'email_sync'],
  [/(?<![\p{L}])(sync|refresh)(?![\p{L}])[^\n]{0,20}(calendar|تقويم)/iu, 'daily_planner', 'calendar_sync'],
  [/(?<![\p{L}])(inbox|email|mail|بريد|إيميل)(?![\p{L}])/iu, 'email_manager', 'email_triage'],
  [/(?<![\p{L}])(plan (my )?(day|today|week)|schedule my|جدول يومي|خطة اليوم)(?![\p{L}])/iu, 'daily_planner', 'plan_day'],
  [/(?<![\p{L}])(conflict|clash|تعارض)(?![\p{L}])/iu, 'daily_planner', 'detect_conflicts'],
  [/(?<![\p{L}])(remind me|تذكير|ذكرني)(?![\p{L}])/iu, 'executive_assistant', 'reminder'],
  [/(?<![\p{L}])(exam|assignment|lecture|course|study|revision|جامعة|اختبار|واجب|مراجعة)(?![\p{L}])/iu, 'academic_assistant', 'study_plan'],
  [/(?<![\p{L}])(integration|connector|mcp|api health|تكامل)(?![\p{L}])/iu, 'integration_manager', 'integration_health'],
  [/(?<![\p{L}])(security|permission|risk|audit|أمن|صلاحيات)(?![\p{L}])/iu, 'security_officer', 'security_review'],
  [/(?<![\p{L}])(find|discover).*(skill|tool|repo|mcp)|github search/iu, 'innovation_manager', 'discover_skills'],
  [/(?<![\p{L}])(design|logo|brand|video|image|poster|تصميم|هوية|فيديو)(?![\p{L}])/iu, 'creative_director', 'creative_brief'],
  [/(?<![\p{L}])(research|find out|sources|verify|ابحث|مصادر)(?![\p{L}])/iu, 'research_analyst', 'research'],
  [/(?<![\p{L}])(compare|versus|vs\.?|which is better|قارن)(?![\p{L}])/iu, 'strategy_analyst', 'compare'],
  [/(?<![\p{L}])(code|bug|repo|deploy|typescript|python|برمجة)(?![\p{L}])/iu, 'software_engineer', 'answer'],
  [/(?<![\p{L}])(competitor|market|revenue|client|business|عميل|سوق|أعمال)(?![\p{L}])/iu, 'business_manager', 'answer'],
  [/(?<![\p{L}])(gym|meal|sleep|workout|family|رياضة|نوم|وجبة|عائلة)(?![\p{L}])/iu, 'lifestyle_assistant', 'plan_day'],
  [/(?<![\p{L}])(automate|workflow|every (day|week)|أتمتة|كل يوم)(?![\p{L}])/iu, 'automation_engineer', 'make_schedule'],
  [/(?<![\p{L}])(brief|summary of (my )?day|what.*need.*know|موجز)(?![\p{L}])/iu, 'chief_of_staff', 'morning_brief'],
];

export function dispatch(text) {
  for (const [re, employee_id, skill] of DISPATCH)
    if (re.test(text)) return { employee_id, skill, matched: true };
  return { employee_id: 'chief_of_staff', skill: 'answer', matched: false };
}

export { classify };
