import { gapi, syncState, saveSync } from './client.js';
import { db } from '../db.js';
import { emit } from '../bus.js';
import { local } from '../time.js';

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

const KIND = [
  [/\b(lecture|class|lab|tutorial|seminar|محاضرة|مختبر)\b/iu, 'class'],
  [/\b(exam|midterm|final|quiz|اختبار|امتحان)\b/iu, 'exam'],
  [/\b(assignment|due|submission|واجب|تسليم)\b/iu, 'assignment'],
  [/\b(gym|workout|training|run|football|رياضة|تمرين)\b/iu, 'workout'],
  [/\b(lunch|dinner|breakfast|iftar|غداء|عشاء|إفطار)\b/iu, 'meal'],
];

/**
 * A Google event → a calendar row. All-day events are kept but given zero
 * length on purpose: they belong on the day without blocking it, so the planner
 * does not lose a whole day to "Exam week".
 */
export function toRow(ev) {
  if (!ev.start) return null;
  const allDay = Boolean(ev.start.date && !ev.start.dateTime);
  const title = (ev.summary || '(untitled)').slice(0, 300);
  let day, start_min, end_min;
  if (allDay) {
    day = ev.start.date;
    start_min = 0; end_min = 0;
  } else {
    const s = local(new Date(ev.start.dateTime));
    const e = local(new Date(ev.end?.dateTime || ev.start.dateTime));
    day = s.day;
    start_min = s.minute;
    // An event running past local midnight is clamped to the end of its day.
    end_min = e.day === s.day ? Math.max(e.minute, s.minute) : 1439;
  }
  let kind = allDay ? 'allday' : 'event';
  if (!allDay) for (const [re, k] of KIND) if (re.test(title)) { kind = k; break; }
  return {
    id: 'gc_' + ev.id, external_id: ev.id, title, kind, day, start_min, end_min,
    fixed: ev.transparency === 'transparent' || allDay ? 0 : 1,
    source: 'google_calendar',
    notes: (ev.location || '').slice(0, 200) || null,
  };
}

const upsert = db.prepare(`INSERT INTO calendar
  (id, title, kind, day, start_min, end_min, fixed, source, notes, external_id)
  VALUES (@id, @title, @kind, @day, @start_min, @end_min, @fixed, @source, @notes, @external_id)
  ON CONFLICT(external_id) DO UPDATE SET title=excluded.title, kind=excluded.kind, day=excluded.day,
    start_min=excluded.start_min, end_min=excluded.end_min, fixed=excluded.fixed, notes=excluded.notes`);
const remove = db.prepare('DELETE FROM calendar WHERE external_id = ?');

/**
 * Google's syncToken gives true incremental sync: after the first pass only
 * changes come back. An expired token (410) means one full re-read, no more.
 */
export async function syncCalendar({ force = false } = {}) {
  const st = syncState('google_calendar');
  try {
    let pageToken, nextSyncToken = null, written = 0, deleted = 0;
    do {
      const url = new URL(API);
      url.searchParams.set('maxResults', '250');
      url.searchParams.set('singleEvents', 'true');
      if (st.cursor && !force) {
        url.searchParams.set('syncToken', st.cursor);
      } else {
        const from = new Date(Date.now() - 2 * 86400000).toISOString();
        const to = new Date(Date.now() + 30 * 86400000).toISOString();
        url.searchParams.set('timeMin', from);
        url.searchParams.set('timeMax', to);
        url.searchParams.set('orderBy', 'startTime');
      }
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      let page;
      try {
        page = await gapi('google_calendar', url.toString());
      } catch (e) {
        if (e.status === 410) return syncCalendar({ force: true });  // token expired
        throw e;
      }
      for (const ev of page.items || []) {
        if (ev.status === 'cancelled') { deleted += remove.run(ev.id).changes; continue; }
        const row = toRow(ev);
        if (row) { upsert.run(row); written += 1; }
      }
      pageToken = page.nextPageToken;
      nextSyncToken = page.nextSyncToken || nextSyncToken;
    } while (pageToken);

    saveSync('google_calendar', { cursor: nextSyncToken, items: written, full: !st.cursor || force });
    emit('integration', { employee_id: 'daily_planner',
      message: written || deleted ? `Calendar: ${written} updated, ${deleted} removed` : 'Calendar: nothing new',
      data: { written, deleted } });
    return { ok: true, mode: st.cursor && !force ? 'incremental' : 'full', updated: written, removed: deleted,
      has_sync_token: Boolean(nextSyncToken), today: local().day };
  } catch (e) {
    saveSync('google_calendar', { error: String(e.message || e).slice(0, 300) });
    return { ok: false, error: String(e.message || e), code: e.code || null };
  }
}
