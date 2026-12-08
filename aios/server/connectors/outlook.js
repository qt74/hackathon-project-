import { callApi, syncState, saveSync } from './client.js';
import { db } from '../db.js';
import { emit } from '../bus.js';
import { local } from '../time.js';
import { triageInbox } from '../skills/triage.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SELECT = 'id,conversationId,subject,from,receivedDateTime,bodyPreview,body,isRead';
const MAX_FIRST = 60;
const MAX_BODY = 4000;
// Ask Graph for UTC so the conversion to Asia/Qatar is ours to make, once.
const PREFER = { prefer: 'outlook.timezone="UTC"' };

const stripHtml = (s) => String(s || '')
  .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s{2,}/g, ' ').trim();

/** A Graph message → an inbox row. Pure, so it is unit-tested. */
export function mailRow(m) {
  const body = m.body?.contentType === 'html'
    ? (stripHtml(m.body.content) || m.bodyPreview || '')
    : (m.body?.content || m.bodyPreview || '');
  const addr = m.from?.emailAddress || {};
  return {
    id: 'ol_' + m.id,
    external_id: m.id,
    thread_id: m.conversationId || null,
    sender: (addr.name ? `${addr.name} <${addr.address || ''}>` : addr.address || 'unknown').slice(0, 300),
    subject: (m.subject || '').slice(0, 500) || '(no subject)',
    body: body.slice(0, MAX_BODY),
    received_at: m.receivedDateTime ? new Date(m.receivedDateTime).toISOString() : new Date().toISOString(),
    labels: m.isRead === false ? 'UNREAD' : '',
    source: 'outlook',
  };
}

/** A Graph event → a calendar row, in local time, all-day kept but zero-length. */
export function eventRow(ev) {
  if (!ev.start?.dateTime) return null;
  const asUtc = (t) => new Date(/[Zz]|[+-]\d\d:\d\d$/.test(t) ? t : t + 'Z');
  const title = (ev.subject || '(untitled)').slice(0, 300);
  let day, start_min, end_min, kind;
  if (ev.isAllDay) {
    day = String(ev.start.dateTime).slice(0, 10);
    start_min = 0; end_min = 0; kind = 'allday';
  } else {
    const s = local(asUtc(ev.start.dateTime));
    const e = local(asUtc(ev.end?.dateTime || ev.start.dateTime));
    day = s.day;
    start_min = s.minute;
    end_min = e.day === s.day ? Math.max(e.minute, s.minute) : 1439;
    kind = 'event';
    const K = [[/\b(lecture|class|lab|tutorial|محاضرة)\b/iu, 'class'], [/\b(exam|midterm|final|اختبار)\b/iu, 'exam'],
      [/\b(gym|workout|training|رياضة)\b/iu, 'workout'], [/\b(lunch|dinner|breakfast|غداء|عشاء)\b/iu, 'meal']];
    for (const [re, k] of K) if (re.test(title)) { kind = k; break; }
  }
  return {
    id: 'ol_' + ev.id, external_id: ev.id, title, kind, day, start_min, end_min,
    fixed: ev.isAllDay || ev.showAs === 'free' ? 0 : 1,
    source: 'outlook_calendar',
    notes: (ev.location?.displayName || '').slice(0, 200) || null,
  };
}

const upsertMail = db.prepare(`INSERT INTO inbox
  (id, sender, subject, body, received_at, source, external_id, thread_id, labels)
  VALUES (@id, @sender, @subject, @body, @received_at, @source, @external_id, @thread_id, @labels)
  ON CONFLICT(external_id) DO UPDATE SET labels=excluded.labels`);
const upsertEvent = db.prepare(`INSERT INTO calendar
  (id, title, kind, day, start_min, end_min, fixed, source, notes, external_id)
  VALUES (@id, @title, @kind, @day, @start_min, @end_min, @fixed, @source, @notes, @external_id)
  ON CONFLICT(external_id) DO UPDATE SET title=excluded.title, kind=excluded.kind, day=excluded.day,
    start_min=excluded.start_min, end_min=excluded.end_min, fixed=excluded.fixed, notes=excluded.notes`);

/** Follow a Graph delta chain to its end, collecting items and the next cursor. */
async function drain(provider, firstUrl) {
  const items = [];
  let url = firstUrl, cursor = null, pages = 0;
  while (url && pages < 25) {
    const page = await callApi(provider, url, { headers: PREFER });
    items.push(...(page.value || []));
    cursor = page['@odata.deltaLink'] || cursor;
    url = page['@odata.nextLink'] || null;
    pages += 1;
  }
  return { items, cursor };
}

/**
 * Outlook mail. The first pass reads the last week of the inbox and then asks
 * Graph for a delta token; every later pass follows that token, so only real
 * changes come back.
 */
export async function syncOutlookMail({ force = false } = {}) {
  const st = syncState('outlook');
  try {
    if (st.cursor && !force) {
      const { items, cursor } = await drain('outlook', st.cursor);
      let added = 0, removed = 0;
      for (const m of items) {
        if (m['@removed']) { removed += db.prepare('DELETE FROM inbox WHERE external_id=?').run(m.id).changes; continue; }
        if (!m.receivedDateTime) continue;        // a change we do not store
        upsertMail.run(mailRow(m));
        added += 1;
      }
      saveSync('outlook', { cursor, items: added });
      const triage = added ? triageInbox() : { processed: 0 };
      emit('integration', { employee_id: 'email_manager',
        message: added || removed ? `Outlook: ${added} new or changed, ${removed} removed` : 'Outlook: nothing new',
        data: { added, removed } });
      return { ok: true, mode: 'incremental', new_messages: added, removed, triaged: triage.processed };
    }

    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    const list = await callApi('outlook',
      `${GRAPH}/me/mailFolders/inbox/messages?$top=${MAX_FIRST}&$select=${SELECT}` +
      `&$filter=receivedDateTime ge ${since}&$orderby=receivedDateTime desc`, { headers: PREFER });
    for (const m of list.value || []) upsertMail.run(mailRow(m));
    // A token that means "from here on", without replaying the mailbox.
    const seed = await callApi('outlook', `${GRAPH}/me/mailFolders/inbox/messages/delta?$deltatoken=latest`, { headers: PREFER });
    saveSync('outlook', { cursor: seed['@odata.deltaLink'] || null, items: (list.value || []).length, full: true });
    const triage = triageInbox();
    emit('integration', { employee_id: 'email_manager', message: `Outlook: first sync, ${(list.value || []).length} messages` });
    return { ok: true, mode: 'full', new_messages: (list.value || []).length, triaged: triage.processed };
  } catch (e) {
    saveSync('outlook', { error: String(e.message || e).slice(0, 300) });
    return { ok: false, error: String(e.message || e), code: e.code || null };
  }
}

/** Outlook calendar, same shape: a window first, then Graph's delta token. */
export async function syncOutlookCalendar({ force = false } = {}) {
  const st = syncState('outlook_calendar');
  try {
    const start = st.cursor && !force
      ? st.cursor
      : `${GRAPH}/me/calendarView/delta?startDateTime=${new Date(Date.now() - 2 * 86400000).toISOString()}` +
        `&endDateTime=${new Date(Date.now() + 30 * 86400000).toISOString()}`;
    const { items, cursor } = await drain('outlook_calendar', start);
    let written = 0, removed = 0;
    for (const ev of items) {
      if (ev['@removed']) { removed += db.prepare('DELETE FROM calendar WHERE external_id=?').run(ev.id).changes; continue; }
      const row = eventRow(ev);
      if (row) { upsertEvent.run(row); written += 1; }
    }
    saveSync('outlook_calendar', { cursor, items: written, full: !st.cursor || force });
    emit('integration', { employee_id: 'daily_planner',
      message: written || removed ? `Outlook calendar: ${written} updated, ${removed} removed` : 'Outlook calendar: nothing new',
      data: { written, removed } });
    return { ok: true, mode: st.cursor && !force ? 'incremental' : 'full', updated: written, removed, has_cursor: Boolean(cursor) };
  } catch (e) {
    saveSync('outlook_calendar', { error: String(e.message || e).slice(0, 300) });
    return { ok: false, error: String(e.message || e), code: e.code || null };
  }
}
