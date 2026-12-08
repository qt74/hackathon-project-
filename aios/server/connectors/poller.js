import { db, getSetting } from '../db.js';
import { syncState } from './client.js';
import { createTask } from '../orchestrator.js';
import { PROVIDERS } from './providers.js';
import { local } from '../time.js';

// Adaptive polling: a connector that keeps finding nothing is asked less often.
// Mail that is actually arriving is checked at the fastest interval.
const STEPS = [5, 10, 20, 30, 60];   // minutes
const level = new Map();             // provider -> index into STEPS
const lastRun = new Map();

export function noteResult(provider, found) {
  const i = level.get(provider) ?? 0;
  level.set(provider, found > 0 ? 0 : Math.min(i + 1, STEPS.length - 1));
}
export const intervalFor = (provider) => STEPS[level.get(provider) ?? 0];

const ALL = Object.keys(PROVIDERS);
const connected = () =>
  db.prepare(`SELECT id FROM integrations WHERE status='connected' AND id IN (${ALL.map(() => '?').join(',')})`)
    .all(...ALL).map((r) => r.id);

const isMail = (p) => PROVIDERS[p].kind === 'mail';
const SKILL = (p) => (isMail(p) ? 'email_sync' : 'calendar_sync');
const OWNER = (p) => (isMail(p) ? 'email_manager' : 'daily_planner');

/** Called on a timer. Enqueues a sync only when one is actually due. */
export function pollTick(now = Date.now()) {
  if (getSetting('halted') === '1') return [];
  const started = [];
  for (const provider of connected()) {
    const due = (lastRun.get(provider) ?? 0) + intervalFor(provider) * 60000;
    if (now < due) continue;
    lastRun.set(provider, now);
    const bucket = Math.floor(now / 60000);
    try {
      createTask({
        title: isMail(provider) ? `Sync ${provider} mail` : `Sync ${provider}`,
        employee_id: OWNER(provider), skill: SKILL(provider), priority: 3,
        args: { provider }, idem_key: `poll:${provider}:${bucket}`,
      });
      started.push(provider);
    } catch { /* a duplicate or a disabled employee: nothing to do */ }
  }
  return started;
}

export function pollStatus() {
  return connected().map((p) => ({
    provider: p, interval_min: intervalFor(p), ...syncState(p),
    next_due_in_min: Math.max(0, Math.round(((lastRun.get(p) ?? 0) + intervalFor(p) * 60000 - Date.now()) / 60000)),
    today: local().day,
  }));
}
export const _reset = () => { level.clear(); lastRun.clear(); };
