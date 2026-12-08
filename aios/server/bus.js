import { EventEmitter } from 'node:events';
import { db } from './db.js';

export const bus = new EventEmitter();
bus.setMaxListeners(0);

const insEvent = db.prepare(
  'INSERT INTO events (kind, employee_id, task_id, message, data) VALUES (?,?,?,?,?)'
);

/**
 * Append to the activity log and push to every connected client.
 * This is the only path the UI animations are driven by — no polling,
 * no model call, no fabricated activity.
 */
export function emit(kind, { employee_id = null, task_id = null, message = '', data = null } = {}) {
  const info = insEvent.run(kind, employee_id, task_id, message, data ? JSON.stringify(data) : null);
  const ev = {
    id: Number(info.lastInsertRowid), kind, employee_id, task_id, message, data,
    at: new Date().toISOString(),
  };
  bus.emit('event', ev);
  return ev;
}

export function recentEvents(limit = 80) {
  return db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(Math.min(limit, 500))
    .map((r) => ({ ...r, data: r.data ? JSON.parse(r.data) : null }))
    .reverse();
}

// Keep the log bounded: zero-token housekeeping.
export function pruneEvents(keep = 5000) {
  db.exec(`DELETE FROM events WHERE id < (SELECT MAX(id) - ${keep} FROM events)`);
}
