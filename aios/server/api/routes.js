import { randomUUID, timingSafeEqual } from 'node:crypto';
import { db, getSetting, setSetting } from '../db.js';
import { config, MODES } from '../config.js';
import { ROLES, ROLE_BY_ID, DEPARTMENTS, STATES } from '../roles.js';
import { SKILLS, dispatch } from '../skills/index.js';
import { emit, recentEvents, bus } from '../bus.js';
import { spend, limits } from '../budget.js';
import { availability, currentMode, complexity, route } from '../router.js';
import { createTask, runTask, employeeState, inFlight, requestApproval } from '../orchestrator.js';
import { addMemory, listMemories, deleteMemory, confirmMemory } from '../memory.js';
import { costReport, budgetReport, integrationHealth, securityReview } from '../skills/reports.js';
import { local, parseHhmm, hhmm } from '../time.js';
import { startAuth, disconnect, redirectUri } from '../connectors/oauth.js';
import { PROVIDERS, VENDORS, clientId } from '../connectors/providers.js';
import { pollStatus } from '../connectors/poller.js';
import { syncState } from '../connectors/client.js';

const all = (sql, ...a) => db.prepare(sql).all(...a);
const one = (sql, ...a) => db.prepare(sql).get(...a);

export function authorized(req, url) {
  if (!config.token) return false; // no token configured = closed, not open
  const hdr = req.headers.authorization || '';
  const given = hdr.startsWith('Bearer ') ? hdr.slice(7) : url.searchParams.get('t') || '';
  const a = Buffer.from(given);
  const b = Buffer.from(config.token);
  return a.length === b.length && timingSafeEqual(a, b);
}

const parseTask = (t) => ({ ...t, result: t.result ? JSON.parse(t.result) : null });

function fullState() {
  const emps = all('SELECT * FROM employees');
  const byId = new Map(emps.map((e) => [e.id, e]));
  return {
    now: local(), timezone: config.tz, currency: config.currency,
    mode: currentMode(), modes: Object.keys(MODES), halted: getSetting('halted') === '1',
    availability: availability(), in_flight: inFlight(),
    departments: DEPARTMENTS,
    employees: ROLES.map((r) => {
      const e = byId.get(r.id) || {};
      return {
        id: r.id, dept: r.dept, seat: r.seat, name: r.name, title: r.title,
        persona: r.persona, duties: r.duties, skills: r.skills, tools: r.tools,
        tier: r.tier, state: e.state || 'idle', activity: e.activity,
        current_task_id: e.current_task_id, enabled: !!e.enabled, permission: e.permission,
        stats: { done: e.tasks_done, failed: e.tasks_failed, tokens_in: e.tokens_in, tokens_out: e.tokens_out, cost_usd: e.cost_usd },
      };
    }),
    counts: {
      queued: one("SELECT COUNT(*) c FROM tasks WHERE status='queued'").c,
      running: one("SELECT COUNT(*) c FROM tasks WHERE status='running'").c,
      approvals: one("SELECT COUNT(*) c FROM approvals WHERE status='pending'").c,
      needs_model: one("SELECT COUNT(*) c FROM tasks WHERE status='needs_model'").c,
    },
    spend: spend(), limits: limits(),
    states: STATES,
  };
}

/** Routing table. Each entry: [method, pattern, handler]. */
export const routes = [
  ['GET', '/api/state', () => fullState()],
  ['GET', '/api/events', (c) => recentEvents(Number(c.url.searchParams.get('limit') || 80))],

  ['GET', '/api/employees', () => fullState().employees],
  ['GET', '/api/employees/:id', (c) => {
    const r = ROLE_BY_ID.get(c.params.id);
    if (!r) return { status: 404, body: { error: 'unknown_employee' } };
    const e = one('SELECT * FROM employees WHERE id=?', r.id);
    return {
      ...r, ...e,
      enabled: !!e.enabled,
      recent: all('SELECT id,title,status,progress,skill,tokens_in,tokens_out,cost_usd,created_at,finished_at FROM tasks WHERE employee_id=? ORDER BY created_at DESC LIMIT 20', r.id),
      pending: all("SELECT id,title,status FROM tasks WHERE employee_id=? AND status IN ('queued','running','waiting_approval','blocked','needs_model')", r.id),
      events: all('SELECT id,at,kind,message FROM events WHERE employee_id=? ORDER BY id DESC LIMIT 20', r.id),
      usage: one('SELECT COALESCE(SUM(tokens_in),0) tin, COALESCE(SUM(tokens_out),0) tout, SUM(cost_usd) cost, COUNT(*) calls FROM ledger WHERE employee_id=?', r.id),
    };
  }],
  ['POST', '/api/employees/:id', (c) => {
    const r = ROLE_BY_ID.get(c.params.id);
    if (!r) return { status: 404, body: { error: 'unknown_employee' } };
    const { enabled, permission, state } = c.body || {};
    if (enabled !== undefined) db.prepare('UPDATE employees SET enabled=? WHERE id=?').run(enabled ? 1 : 0, r.id);
    if (permission && ['propose', 'act', 'none'].includes(permission))
      db.prepare('UPDATE employees SET permission=? WHERE id=?').run(permission, r.id);
    if (state === 'paused' || state === 'idle') employeeState(r.id, state, state === 'paused' ? 'Paused by the owner' : null, null);
    emit('employee', { employee_id: r.id, message: 'Settings changed by the owner', data: c.body });
    return one('SELECT * FROM employees WHERE id=?', r.id);
  }],

  ['GET', '/api/tasks', (c) => {
    const s = c.url.searchParams.get('status');
    const rows = s ? all('SELECT * FROM tasks WHERE status=? ORDER BY created_at DESC LIMIT 100', s)
                   : all('SELECT * FROM tasks ORDER BY created_at DESC LIMIT 100');
    return rows.map(parseTask);
  }],
  ['GET', '/api/tasks/:id', (c) => {
    const t = one('SELECT * FROM tasks WHERE id=?', c.params.id);
    return t ? parseTask(t) : { status: 404, body: { error: 'not_found' } };
  }],
  ['POST', '/api/tasks', (c) => {
    const b = c.body || {};
    if (!b.title) return { status: 400, body: { error: 'title_required' } };
    const t = createTask({
      title: String(b.title).slice(0, 200), brief: String(b.brief || '').slice(0, 8000),
      employee_id: b.employee_id, skill: b.skill, priority: Number(b.priority) || 5,
      lang: b.lang === 'ar' ? 'ar' : 'en', args: b.args, idem_key: b.idem_key,
    });
    return { status: 201, body: parseTask(t) };
  }],
  ['POST', '/api/tasks/:id/cancel', (c) => {
    const t = one('SELECT * FROM tasks WHERE id=?', c.params.id);
    if (!t) return { status: 404, body: { error: 'not_found' } };
    db.prepare("UPDATE tasks SET status='cancelled', finished_at=datetime('now') WHERE id=?").run(t.id);
    if (t.employee_id) employeeState(t.employee_id, 'idle', null, null);
    emit('task', { employee_id: t.employee_id, task_id: t.id, message: 'Cancelled by the owner', data: { status: 'cancelled' } });
    return { ok: true };
  }],
  ['POST', '/api/tasks/:id/retry', async (c) => {
    const t = one('SELECT * FROM tasks WHERE id=?', c.params.id);
    if (!t) return { status: 404, body: { error: 'not_found' } };
    db.prepare("UPDATE tasks SET status='queued', error=NULL, attempts=0, run_after=NULL WHERE id=?").run(t.id);
    return { ok: true };
  }],
  ['POST', '/api/tasks/:id/priority', (c) => {
    const p = Math.max(1, Math.min(9, Number(c.body?.priority) || 5));
    db.prepare('UPDATE tasks SET priority=? WHERE id=?').run(p, c.params.id);
    return { ok: true, priority: p };
  }],

  // Free-text entry point. Routing itself costs nothing.
  ['POST', '/api/chat', (c) => {
    const text = String(c.body?.text || '').trim();
    if (!text) return { status: 400, body: { error: 'text_required' } };
    const d = dispatch(text);
    const t = createTask({
      title: text.slice(0, 120), brief: text, employee_id: c.body?.employee_id || d.employee_id,
      skill: c.body?.skill || d.skill, lang: c.body?.lang === 'ar' ? 'ar' : 'en',
      priority: 7, args: c.body?.args,
    });
    return { status: 201, body: { task: parseTask(t), routed_to: d, plan: route({ ...t, args: {} }), complexity: complexity(t) } };
  }],

  ['GET', '/api/approvals', () => all('SELECT * FROM approvals ORDER BY created_at DESC LIMIT 100')
    .map((a) => ({ ...a, payload: a.payload ? JSON.parse(a.payload) : null }))],
  ['POST', '/api/approvals/:id/decide', (c) => {
    const a = one('SELECT * FROM approvals WHERE id=?', c.params.id);
    if (!a) return { status: 404, body: { error: 'not_found' } };
    if (a.status !== 'pending') return { status: 409, body: { error: 'already_decided', status: a.status } };
    const approve = c.body?.decision === 'approve';
    db.prepare("UPDATE approvals SET status=?, decided_at=datetime('now') WHERE id=?")
      .run(approve ? 'approved' : 'rejected', a.id);
    if (a.task_id) db.prepare('UPDATE tasks SET status=? WHERE id=?')
      .run(approve ? 'queued' : 'cancelled', a.task_id);
    if (a.employee_id) employeeState(a.employee_id, 'idle', null, null);
    emit('approval', { employee_id: a.employee_id, task_id: a.task_id,
      message: `${approve ? 'Approved' : 'Rejected'}: ${a.detail}`, data: { id: a.id } });
    return { ok: true, status: approve ? 'approved' : 'rejected' };
  }],

  ['GET', '/api/memories', () => listMemories()],
  ['POST', '/api/memories', (c) => {
    if (!c.body?.text) return { status: 400, body: { error: 'text_required' } };
    const id = addMemory({ text: c.body.text, kind: c.body.kind || 'fact', tags: c.body.tags || '',
      confirmed: c.body.confirmed ? 1 : 0, expires_at: c.body.expires_at || null });
    return { status: 201, body: { id } };
  }],
  ['POST', '/api/memories/:id/confirm', (c) => ({ ok: confirmMemory(c.params.id, c.body?.confirmed !== false) })],
  ['DELETE', '/api/memories/:id', (c) => ({ ok: deleteMemory(c.params.id) })],

  // ---- connectors ---------------------------------------------------------
  ['GET', '/api/connect/start', (c) => {
    const out = startAuth({
      provider: c.url.searchParams.get('provider'),
      write: c.url.searchParams.get('write') === '1',
    });
    return out.ok ? out : { status: 400, body: out };
  }],
  ['POST', '/api/connectors/:id/sync', (c) => {
    const p = PROVIDERS[c.params.id];
    if (!p) return { status: 400, body: { error: 'not_syncable' } };
    const mail = p.kind === 'mail';
    const t = createTask({
      title: mail ? `Sync ${c.params.id} mail` : `Sync ${c.params.id}`,
      employee_id: mail ? 'email_manager' : 'daily_planner',
      skill: mail ? 'email_sync' : 'calendar_sync', priority: 8,
      args: { provider: c.params.id, force: c.body?.force === true },
    });
    return { status: 201, body: { task_id: t.id } };
  }],
  ['POST', '/api/connectors/:id/disconnect', async (c) => await disconnect(c.params.id)],
  ['GET', '/api/connectors/status', () => ({
    redirect_uri: redirectUri(),
    vendors: Object.fromEntries(Object.values(VENDORS).map((v) => [v.id,
      { name: v.name, client_configured: Boolean(clientId(v.id)), setup: v.setup, client_id_env: v.clientIdEnv }])),
    providers: Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, { vendor: p.vendor, kind: p.kind }])),
    polling: pollStatus(),
    sync: Object.fromEntries(Object.keys(PROVIDERS).map((id) => [id, syncState(id)])),
  })],

  ['GET', '/api/cost', () => costReport()],
  ['GET', '/api/budget', () => budgetReport()],
  ['GET', '/api/integrations', () => integrationHealth()],
  ['GET', '/api/security', () => securityReview()],

  ['GET', '/api/calendar', (c) => all('SELECT * FROM calendar WHERE day=? ORDER BY start_min',
    c.url.searchParams.get('day') || local().day)],
  ['POST', '/api/calendar', (c) => {
    const b = c.body || {};
    const s = parseHhmm(b.from), e = parseHhmm(b.to);
    if (!b.title || s === null || e === null || e <= s) return { status: 400, body: { error: 'need_title_from_to' } };
    const id = 'cal_' + randomUUID().slice(0, 8);
    db.prepare(`INSERT INTO calendar (id,title,kind,day,start_min,end_min,fixed,notes)
      VALUES (?,?,?,?,?,?,?,?)`).run(id, b.title, b.kind || 'event', b.day || local().day, s, e,
      b.fixed === false ? 0 : 1, b.notes || null);
    return { status: 201, body: { id, from: hhmm(s), to: hhmm(e) } };
  }],
  ['DELETE', '/api/calendar/:id', (c) => ({ ok: db.prepare('DELETE FROM calendar WHERE id=?').run(c.params.id).changes > 0 })],

  ['GET', '/api/inbox', () => all('SELECT * FROM inbox ORDER BY received_at DESC LIMIT 100')],
  ['POST', '/api/inbox', (c) => {
    const b = c.body || {};
    if (!b.sender || !b.subject) return { status: 400, body: { error: 'need_sender_subject' } };
    const id = 'mail_' + randomUUID().slice(0, 8);
    db.prepare(`INSERT INTO inbox (id,sender,subject,body,received_at,source)
      VALUES (?,?,?,?,?,?)`).run(id, b.sender, b.subject, b.body || '', b.received_at || new Date().toISOString(), b.source || 'manual');
    return { status: 201, body: { id } };
  }],

  ['GET', '/api/expenses', () => all('SELECT * FROM expenses ORDER BY amount_qar DESC')],
  ['POST', '/api/expenses', (c) => {
    const b = c.body || {};
    if (!b.label || !Number.isFinite(Number(b.amount_qar))) return { status: 400, body: { error: 'need_label_amount' } };
    const id = 'exp_' + randomUUID().slice(0, 8);
    db.prepare('INSERT INTO expenses (id,label,amount_qar,period,category,day) VALUES (?,?,?,?,?,?)')
      .run(id, b.label, Number(b.amount_qar), b.period || 'monthly', b.category || 'other', b.day || null);
    return { status: 201, body: { id } };
  }],
  ['DELETE', '/api/expenses/:id', (c) => ({ ok: db.prepare('DELETE FROM expenses WHERE id=?').run(c.params.id).changes > 0 })],

  ['GET', '/api/schedules', () => all('SELECT * FROM schedules ORDER BY at_minute')
    .map((s) => ({ ...s, at: hhmm(s.at_minute), enabled: !!s.enabled }))],
  ['POST', '/api/schedules/:id/toggle', (c) => {
    const s = one('SELECT * FROM schedules WHERE id=?', c.params.id);
    if (!s) return { status: 404, body: { error: 'not_found' } };
    db.prepare('UPDATE schedules SET enabled=? WHERE id=?').run(s.enabled ? 0 : 1, s.id);
    return { ok: true, enabled: !s.enabled };
  }],

  ['GET', '/api/settings', () => ({
    mode: getSetting('mode'), halted: getSetting('halted') === '1',
    memory_enabled: getSetting('memory_enabled') === '1',
    wake: hhmm(Number(getSetting('wake_min', '390'))), sleep: hhmm(Number(getSetting('sleep_min', '1410'))),
    ...limits(), skills: Object.keys(SKILLS),
  })],
  ['POST', '/api/settings', (c) => {
    const b = c.body || {};
    if (b.mode && MODES[b.mode]) { setSetting('mode', b.mode); emit('settings', { message: `Mode: ${b.mode}` }); }
    if (b.halted !== undefined) { setSetting('halted', b.halted ? '1' : '0');
      emit('settings', { message: b.halted ? 'EMERGENCY STOP — all work halted' : 'Work resumed' }); }
    if (b.memory_enabled !== undefined) setSetting('memory_enabled', b.memory_enabled ? '1' : '0');
    for (const k of ['budget_daily_usd', 'budget_monthly_usd', 'budget_task_usd'])
      if (Number.isFinite(Number(b[k])) && b[k] !== undefined) setSetting(k, Number(b[k]));
    if (parseHhmm(b.wake) !== null) setSetting('wake_min', parseHhmm(b.wake));
    if (parseHhmm(b.sleep) !== null) setSetting('sleep_min', parseHhmm(b.sleep));
    return { ok: true };
  }],

  ['POST', '/api/halt', (c) => {
    setSetting('halted', c.body?.halted === false ? '0' : '1');
    const halted = getSetting('halted') === '1';
    if (halted) {
      db.prepare("UPDATE tasks SET status='cancelled' WHERE status IN ('queued','running')").run();
      db.prepare("UPDATE employees SET state='offline', activity='Halted', current_task_id=NULL").run();
    } else {
      db.prepare("UPDATE employees SET state='idle', activity=NULL").run();
    }
    emit('settings', { message: halted ? 'EMERGENCY STOP' : 'Resumed' });
    return { ok: true, halted };
  }],
];

export { fullState, bus, runTask, requestApproval };
