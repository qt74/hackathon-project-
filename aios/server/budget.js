import { db, getSetting } from './db.js';
import { config, costUsd, toQar } from './config.js';
import { today, thisMonth } from './time.js';
import { emit } from './bus.js';

const sumDay = db.prepare('SELECT COALESCE(SUM(cost_usd),0) s, COALESCE(SUM(tokens_in),0) ti, COALESCE(SUM(tokens_out),0) to_ FROM ledger WHERE day = ?');
const sumMonth = db.prepare("SELECT COALESCE(SUM(cost_usd),0) s FROM ledger WHERE day LIKE ? || '%'");

export function limits() {
  return {
    daily_usd: Number(getSetting('budget_daily_usd', '2')),
    monthly_usd: Number(getSetting('budget_monthly_usd', '40')),
    task_usd: Number(getSetting('budget_task_usd', '0.5')),
  };
}

export function spend() {
  const d = sumDay.get(today());
  const m = sumMonth.get(thisMonth());
  return {
    day_usd: d.s, day_tokens_in: d.ti, day_tokens_out: d.to_,
    month_usd: m.s,
    day_qar: toQar(d.s), month_qar: toQar(m.s),
    currency: config.currency, usd_qar: config.usdToQar,
  };
}

/**
 * Checked before every model call. Returns {ok} or {ok:false, reason}.
 * Tokens priced null (model price not configured) cannot be budgeted, so
 * they are counted against the *token* caps only — and said so plainly.
 */
export function checkBudget({ estTokens = 0, tier = 'small' } = {}) {
  if (getSetting('halted') === '1') return { ok: false, reason: 'halted' };
  const l = limits();
  const s = spend();
  if (l.monthly_usd > 0 && s.month_usd >= l.monthly_usd) return { ok: false, reason: 'monthly_budget' };
  if (l.daily_usd > 0 && s.day_usd >= l.daily_usd) return { ok: false, reason: 'daily_budget' };
  const est = costUsd(tier, { input_tokens: estTokens, output_tokens: Math.ceil(estTokens / 3) });
  if (est !== null && l.task_usd > 0 && est > l.task_usd) return { ok: false, reason: 'task_budget', est_usd: est };
  return { ok: true, est_usd: est };
}

const insLedger = db.prepare(`INSERT INTO ledger
 (day, employee_id, task_id, tier, model, tokens_in, tokens_out, tokens_cached, cost_usd, note)
 VALUES (?,?,?,?,?,?,?,?,?,?)`);

/** Record real usage reported by the provider. Never estimated. */
export function record({ employee_id, task_id, tier, model, usage, note = null }) {
  const tin = usage.input_tokens || 0;
  const tout = usage.output_tokens || 0;
  const tcache = usage.cache_read_input_tokens || 0;
  const cost = costUsd(tier, usage);
  insLedger.run(today(), employee_id, task_id, tier, model, tin, tout, tcache, cost, note);
  if (employee_id) {
    db.prepare(`UPDATE employees SET tokens_in=tokens_in+?, tokens_out=tokens_out+?,
      cost_usd=cost_usd+? WHERE id=?`).run(tin, tout, cost || 0, employee_id);
  }
  if (task_id) {
    db.prepare(`UPDATE tasks SET tokens_in=tokens_in+?, tokens_out=tokens_out+?,
      cost_usd=COALESCE(cost_usd,0)+?, tier=? WHERE id=?`).run(tin, tout, cost || 0, tier, task_id);
  }
  const l = limits();
  const s = spend();
  if (l.daily_usd > 0 && s.day_usd >= l.daily_usd) {
    emit('budget', { message: 'Daily budget reached — model calls paused.', data: s });
  }
  return { tokens_in: tin, tokens_out: tout, tokens_cached: tcache, cost_usd: cost };
}

export function byEmployee() {
  return db.prepare(`SELECT employee_id, SUM(tokens_in) tin, SUM(tokens_out) tout,
    SUM(cost_usd) cost, COUNT(*) calls FROM ledger GROUP BY employee_id`).all();
}
