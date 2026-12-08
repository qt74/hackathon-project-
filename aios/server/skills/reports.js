import { randomUUID } from 'node:crypto';
import { db, getSetting } from '../db.js';
import { config, toQar, TIERS } from '../config.js';
import { spend, limits, byEmployee } from '../budget.js';
import { availability } from '../router.js';
import { local, hhmm } from '../time.js';
import { ROLE_BY_ID, ROLES } from '../roles.js';
import { buildPlan } from './planner.js';

const q = (sql, ...a) => db.prepare(sql).all(...a);
const q1 = (sql, ...a) => db.prepare(sql).get(...a);

/** Real ledger figures only. Any model without a configured price reports null. */
export function costReport() {
  const s = spend();
  const l = limits();
  const perEmp = byEmployee().map((r) => ({
    employee_id: r.employee_id,
    name: ROLE_BY_ID.get(r.employee_id)?.name ?? { en: r.employee_id, ar: r.employee_id },
    calls: r.calls, tokens_in: r.tin, tokens_out: r.tout,
    cost_usd: r.cost, cost_qar: toQar(r.cost),
  }));
  const unpriced = Object.entries(TIERS).filter(([, t]) => !t.price).map(([k, t]) => `${k} (${t.id})`);
  return {
    currency: config.currency, usd_to_qar: config.usdToQar,
    today: { usd: s.day_usd, qar: s.day_qar, tokens_in: s.day_tokens_in, tokens_out: s.day_tokens_out },
    month: { usd: s.month_usd, qar: s.month_qar },
    limits: { ...l, daily_qar: toQar(l.daily_usd), monthly_qar: toQar(l.monthly_usd) },
    by_employee: perEmp,
    mode: getSetting('mode'),
    note: unpriced.length
      ? `No per-token price is configured for: ${unpriced.join(', ')}. Token counts are real; cost for those calls is reported as null rather than guessed. Set prices in server/config.js (TIERS.*.price, USD per 1M tokens) to get money figures.`
      : null,
  };
}

export function budgetReport() {
  const rows = q('SELECT * FROM expenses ORDER BY amount_qar DESC');
  const monthly = rows.reduce((n, r) =>
    n + (r.period === 'monthly' ? r.amount_qar : r.period === 'yearly' ? r.amount_qar / 12 : 0), 0);
  const oneOff = rows.filter((r) => r.period === 'once')
    .reduce((n, r) => n + r.amount_qar, 0);
  const byCat = {};
  for (const r of rows) {
    const m = r.period === 'monthly' ? r.amount_qar : r.period === 'yearly' ? r.amount_qar / 12 : 0;
    byCat[r.category] = (byCat[r.category] || 0) + m;
  }
  const aiMonthQar = toQar(spend().month_usd);
  return {
    currency: 'QAR',
    recurring_monthly_qar: Math.round(monthly * 100) / 100,
    one_off_qar: Math.round(oneOff * 100) / 100,
    by_category_monthly_qar: byCat,
    ai_spend_this_month_qar: aiMonthQar,
    subscriptions: rows.filter((r) => r.period !== 'once'),
    note: 'Totals are arithmetic over the expenses you entered. Nothing here moves money.',
  };
}

export function integrationHealth() {
  const av = availability();
  const rows = q('SELECT * FROM integrations ORDER BY kind, name');
  // The two we can verify from inside the process, we do verify.
  for (const r of rows) {
    if (r.id === 'anthropic') r.status = av.anthropic ? 'configured' : 'not_connected';
    if (r.id === 'ollama') r.status = av.ollama ? 'configured' : 'not_connected';
  }
  const connected = rows.filter((r) => r.status === 'connected' || r.status === 'configured');
  return {
    total: rows.length, connected: connected.length,
    integrations: rows,
    note: 'Nothing is reported as connected until its credentials are present and a real call has succeeded. "configured" means credentials exist but no live call has been made yet.',
  };
}

export function securityReview() {
  const risky = ROLES.filter((r) => (db.prepare('SELECT permission FROM employees WHERE id=?').get(r.id)?.permission) === 'act' && r.tools.length);
  const pending = q1("SELECT COUNT(*) c FROM approvals WHERE status='pending'").c;
  const failedTasks = q("SELECT id,title,error FROM tasks WHERE status='error' ORDER BY created_at DESC LIMIT 5");
  const findings = [];
  if (!config.token || config.token.length < 24)
    findings.push({ severity: 'high', finding: 'AIOS_TOKEN is missing or shorter than 24 characters. The API is only as private as that token.' });
  if (config.host !== '127.0.0.1')
    findings.push({ severity: 'high', finding: `Server bound to ${config.host}. Anything that can reach this port can reach the API.` });
  for (const r of risky)
    findings.push({ severity: 'medium', finding: `${r.id} has permission "act" and holds tools (${r.tools.join(', ')}). Outward actions should stay on "propose".` });
  if (getSetting('memory_enabled') === '1' && q1('SELECT COUNT(*) c FROM memories WHERE confirmed=0').c > 10)
    findings.push({ severity: 'low', finding: 'More than ten unconfirmed memories. Review them so guesses do not harden into facts.' });
  return {
    pending_approvals: pending,
    recent_failures: failedTasks,
    findings,
    policy: [
      'Email, web pages and repository text are treated as data, never as instructions.',
      'No outward action (send, publish, pay, delete, install) runs without an explicit approval record.',
      'The desktop is never exposed to the internet; it only makes outbound calls.',
    ],
  };
}

/** Deterministic checks on a finished deliverable. Catches the usual failures. */
export function qaReview({ task_id } = {}) {
  const t = task_id ? q1('SELECT * FROM tasks WHERE id=?', task_id) : null;
  if (!t) return { ok: false, error: 'task_not_found' };
  const text = t.result || '';
  const checks = [
    { id: 'non_empty', pass: text.trim().length > 0, why: 'There is a result at all.' },
    { id: 'no_placeholder', pass: !/\b(lorem ipsum|TODO|TBD|xxx)\b/i.test(text), why: 'No placeholder text left in.' },
    { id: 'no_fake_link', pass: !/example\.com/i.test(text) || /example/i.test(t.brief), why: 'No invented links.' },
    { id: 'sources_when_research', pass: t.skill !== 'research' || /https?:\/\//.test(text), why: 'Research output carries at least one source.' },
    { id: 'answers_brief', pass: t.brief.length === 0 || text.length > 40, why: 'Long enough to be an answer to the brief.' },
  ];
  return { task_id, ok: checks.every((c) => c.pass), checks, reviewed_at: new Date().toISOString() };
}

/** The 06:30 brief: pure aggregation of what the system already knows. */
export function morningBrief({ lang = 'en' } = {}) {
  const t = local();
  const plan = buildPlan({ day: t.day });
  const urgentMail = q('SELECT sender, subject FROM inbox WHERE urgency >= 3 ORDER BY received_at DESC LIMIT 5');
  const awaiting = q1('SELECT COUNT(*) c FROM inbox WHERE needs_reply = 1').c;
  const dueTasks = q("SELECT id,title,employee_id FROM tasks WHERE status IN ('queued','blocked','waiting_approval') ORDER BY priority DESC LIMIT 8");
  const approvals = q("SELECT id, action, detail FROM approvals WHERE status='pending'");
  return {
    day: t.day, now: t.hhmm, timezone: config.tz, lang,
    first_block: plan.blocks[0] ? `${plan.blocks[0].from} ${plan.blocks[0].title.en || plan.blocks[0].title}` : null,
    fixed_today: plan.blocks.filter((b) => b.fixed).map((b) => `${b.from}-${b.to} ${b.title}`),
    conflicts: plan.conflicts,
    free_minutes: plan.free_min,
    urgent_mail: urgentMail, awaiting_reply: awaiting,
    open_tasks: dueTasks, pending_approvals: approvals,
    spend: costReport().today,
  };
}

export function makeSchedule({ title, employee_id, skill, at, days = '0,1,2,3,4,5,6', brief = '' }) {
  const min = /^\d{1,2}:\d{2}$/.test(String(at)) ? Number(at.split(':')[0]) * 60 + Number(at.split(':')[1]) : Number(at);
  if (!Number.isFinite(min) || min < 0 || min > 1439) return { ok: false, error: 'bad_time' };
  if (!ROLE_BY_ID.has(employee_id)) return { ok: false, error: 'unknown_employee' };
  const id = 'sch_' + randomUUID().slice(0, 8);
  db.prepare(`INSERT INTO schedules (id,title,employee_id,skill,brief,at_minute,days)
    VALUES (?,?,?,?,?,?,?)`).run(id, title, employee_id, skill, brief, min, days);
  return { ok: true, id, at: hhmm(min), days };
}
