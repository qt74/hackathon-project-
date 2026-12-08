import { gapi, syncState, saveSync } from './client.js';
import { db } from '../db.js';
import { emit } from '../bus.js';
import { triageInbox } from '../skills/triage.js';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const MAX_FIRST = 60;         // first sync reads a week, not a lifetime
const MAX_BODY = 4000;

const header = (headers, name) =>
  (headers || []).find((h) => h.name.toLowerCase() === name)?.value || '';

/** Depth-first search for the first text/plain part; falls back to the snippet. */
export function extractBody(payload, snippet = '') {
  const walk = (part) => {
    if (!part) return null;
    if (part.mimeType === 'text/plain' && part.body?.data)
      return Buffer.from(part.body.data, 'base64url').toString('utf8');
    for (const p of part.parts || []) { const got = walk(p); if (got) return got; }
    return null;
  };
  const text = walk(payload);
  if (text) return text.replace(/\r\n/g, '\n').slice(0, MAX_BODY);
  if (payload?.body?.data && payload.mimeType?.startsWith('text/'))
    return Buffer.from(payload.body.data, 'base64url').toString('utf8').replace(/<[^>]+>/g, ' ').slice(0, MAX_BODY);
  return snippet.slice(0, MAX_BODY);
}

/** Google's message shape → our inbox row. Pure, so it is unit-tested. */
export function toRow(msg) {
  const h = msg.payload?.headers;
  const dateMs = Number(msg.internalDate) || Date.parse(header(h, 'date')) || Date.now();
  return {
    id: 'gm_' + msg.id,
    external_id: msg.id,
    thread_id: msg.threadId || null,
    sender: header(h, 'from').slice(0, 300),
    subject: header(h, 'subject').slice(0, 500) || '(no subject)',
    body: extractBody(msg.payload, msg.snippet || ''),
    received_at: new Date(dateMs).toISOString(),
    labels: (msg.labelIds || []).join(','),
    source: 'gmail',
  };
}

const upsert = db.prepare(`INSERT INTO inbox
  (id, sender, subject, body, received_at, source, external_id, thread_id, labels)
  VALUES (@id, @sender, @subject, @body, @received_at, @source, @external_id, @thread_id, @labels)
  ON CONFLICT(external_id) DO UPDATE SET labels=excluded.labels`);

async function fetchMessages(ids) {
  const rows = [];
  // Small, serial batches: polite to the API and predictable in memory.
  for (const id of ids) {
    const msg = await gapi('gmail', `${API}/messages/${id}?format=full`);
    rows.push(toRow(msg));
  }
  return rows;
}

/**
 * Incremental where Gmail allows it. The first run reads the last week; every
 * later run asks only what changed since the stored historyId, so unchanged
 * mail is never fetched, never re-summarised and never re-charged.
 */
export async function syncGmail({ force = false } = {}) {
  const st = syncState('gmail');
  try {
    if (st.cursor && !force) {
      let pageToken, newIds = new Set(), historyId = st.cursor;
      do {
        const url = new URL(`${API}/history`);
        url.searchParams.set('startHistoryId', st.cursor);
        url.searchParams.set('historyTypes', 'messageAdded');
        url.searchParams.set('maxResults', '200');
        if (pageToken) url.searchParams.set('pageToken', pageToken);
        let page;
        try {
          page = await gapi('gmail', url.toString());
        } catch (e) {
          if (e.status === 404) return syncGmail({ force: true });   // cursor too old
          throw e;
        }
        for (const h of page.history || [])
          for (const m of h.messagesAdded || []) newIds.add(m.message.id);
        historyId = page.historyId || historyId;
        pageToken = page.nextPageToken;
      } while (pageToken);

      const known = new Set(db.prepare('SELECT external_id FROM inbox WHERE external_id IS NOT NULL').all().map((r) => r.external_id));
      const fetchIds = [...newIds].filter((id) => !known.has(id)).slice(0, 100);
      const rows = await fetchMessages(fetchIds);
      for (const r of rows) upsert.run(r);
      saveSync('gmail', { cursor: String(historyId), items: rows.length });
      const triage = rows.length ? triageInbox() : { processed: 0 };
      emit('integration', { employee_id: 'email_manager',
        message: rows.length ? `Gmail: ${rows.length} new` : 'Gmail: nothing new',
        data: { new: rows.length } });
      return { ok: true, mode: 'incremental', new_messages: rows.length, triaged: triage.processed, cursor: String(historyId) };
    }

    // Full (first) sync.
    const list = await gapi('gmail', `${API}/messages?q=newer_than:7d&maxResults=${MAX_FIRST}`);
    const ids = (list.messages || []).map((m) => m.id);
    const rows = await fetchMessages(ids);
    for (const r of rows) upsert.run(r);
    const profile = await gapi('gmail', `${API}/profile`);
    saveSync('gmail', { cursor: String(profile.historyId), items: rows.length, full: true });
    const triage = triageInbox();
    emit('integration', { employee_id: 'email_manager', message: `Gmail: first sync, ${rows.length} messages`, data: { count: rows.length } });
    return { ok: true, mode: 'full', new_messages: rows.length, triaged: triage.processed, cursor: String(profile.historyId) };
  } catch (e) {
    saveSync('gmail', { error: String(e.message || e).slice(0, 300) });
    return { ok: false, error: String(e.message || e), code: e.code || null };
  }
}
