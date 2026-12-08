import { randomUUID } from 'node:crypto';
import { db, getSetting } from '../db.js';
import { local, hhmm } from '../time.js';
import { recall } from '../memory.js';

const MIN_SLACK = 20;          // never butt two blocks together
const MAX_COMMITTED = 10 * 60; // cap on planned work+study in one day

const dayEvents = (day) =>
  db.prepare('SELECT * FROM calendar WHERE day = ? ORDER BY start_min').all(day);

/** Overlapping fixed commitments. Pure arithmetic — no model involved. */
export function findConflicts(events) {
  const out = [];
  const fixed = events.filter((e) => e.fixed).sort((a, b) => a.start_min - b.start_min);
  for (let i = 1; i < fixed.length; i++) {
    const p = fixed[i - 1], c = fixed[i];
    if (c.start_min < p.end_min) {
      out.push({
        a: { id: p.id, title: p.title, from: hhmm(p.start_min), to: hhmm(p.end_min) },
        b: { id: c.id, title: c.title, from: hhmm(c.start_min), to: hhmm(c.end_min) },
        overlap_min: Math.min(p.end_min, c.end_min) - c.start_min,
      });
    }
  }
  return out;
}

function gaps(events, from, to) {
  const busy = events.map((e) => [e.start_min, e.end_min]).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const b of busy) {
    const last = merged[merged.length - 1];
    if (last && b[0] <= last[1]) last[1] = Math.max(last[1], b[1]);
    else merged.push([...b]);
  }
  const out = [];
  let cur = from;
  for (const [s, e] of merged) {
    if (s - cur >= 25) out.push([cur, s]);
    cur = Math.max(cur, e);
  }
  if (to - cur >= 25) out.push([cur, to]);
  return out;
}

/**
 * Deterministic day builder. Fixed commitments are never moved; the rest of
 * the day is filled from a needs list in priority order, each block separated
 * by slack, and the total committed time is capped so the day stays liveable.
 */
export function buildPlan({ day = local().day } = {}) {
  const events = dayEvents(day);
  const wake = Number(getSetting('wake_min', '390'));
  const sleep = Number(getSetting('sleep_min', '1410'));
  const conflicts = findConflicts(events);

  const pendingAcademic = db.prepare(
    "SELECT COUNT(*) c FROM tasks WHERE status IN ('queued','running','blocked') AND employee_id='academic_assistant'"
  ).get().c;
  const habits = recall('gym exercise walk family prayer meal sleep', { k: 8, tags: ['lifestyle'] });
  const wantsMovement = habits.some((h) => /gym|walk|run|exercise|رياضة|مشي/i.test(h.text));

  const needs = [
    { kind: 'meal',   title: { en: 'Breakfast', ar: 'الإفطار' },           dur: 30, window: [wake, wake + 150], must: true },
    { kind: 'focus',  title: { en: 'Deep work block', ar: 'عمل مركّز' },    dur: 90, window: [wake + 60, 13 * 60] },
    { kind: 'meal',   title: { en: 'Lunch', ar: 'الغداء' },                dur: 45, window: [12 * 60, 15 * 60], must: true },
    { kind: 'study',  title: { en: 'Study / revision', ar: 'دراسة ومراجعة' }, dur: pendingAcademic ? 100 : 50, window: [14 * 60, 20 * 60] },
    { kind: 'admin',  title: { en: 'Admin & inbox', ar: 'المهام الإدارية والبريد' }, dur: 30, window: [9 * 60, 19 * 60] },
    ...(wantsMovement ? [{ kind: 'movement', title: { en: 'Movement', ar: 'حركة ورياضة' }, dur: 45, window: [16 * 60, 21 * 60] }] : []),
    { kind: 'family', title: { en: 'Family time', ar: 'وقت العائلة' },      dur: 60, window: [18 * 60, 22 * 60] },
    { kind: 'rest',   title: { en: 'Free / rest', ar: 'راحة ووقت حر' },     dur: 60, window: [19 * 60, sleep - 60], must: true },
  ];

  const placed = events.map((e) => ({
    id: e.id, kind: e.kind, title: e.title, from: hhmm(e.start_min), to: hhmm(e.end_min),
    start_min: e.start_min, end_min: e.end_min, fixed: true,
  }));
  const warnings = [];
  let committed = 0;

  for (const need of needs) {
    if (!need.must && committed >= MAX_COMMITTED) { warnings.push(`skipped_${need.kind}_day_full`); continue; }
    const free = gaps(placed.map((p) => ({ start_min: p.start_min - MIN_SLACK, end_min: p.end_min + MIN_SLACK })), wake, sleep);
    const slot = free
      .map(([s, e]) => [Math.max(s, need.window[0]), Math.min(e, need.window[1])])
      .find(([s, e]) => e - s >= need.dur);
    if (!slot) { warnings.push(`no_slot_${need.kind}`); continue; }
    const start = slot[0];
    placed.push({
      id: 'plan_' + randomUUID().slice(0, 6), kind: need.kind, title: need.title,
      from: hhmm(start), to: hhmm(start + need.dur),
      start_min: start, end_min: start + need.dur, fixed: false,
    });
    if (need.kind === 'focus' || need.kind === 'study' || need.kind === 'admin') committed += need.dur;
  }

  placed.sort((a, b) => a.start_min - b.start_min);
  return {
    day, wake: hhmm(wake), sleep: hhmm(sleep),
    blocks: placed, conflicts, warnings,
    committed_min: committed,
    free_min: gaps(placed, wake, sleep).reduce((n, [s, e]) => n + (e - s), 0),
  };
}
