import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AIOS_DB = join(mkdtempSync(join(tmpdir(), 'aios-ol-')), 'test.db');
process.env.AIOS_TOKEN = 'test-token-that-is-long-enough-123';
process.env.AIOS_NO_LISTEN = '1';
process.env.MS_CLIENT_ID = '11111111-2222-3333-4444-555555555555';

const { db } = await import('../server/db.js');
const { putSecret } = await import('../server/secrets.js');
const { startAuth, redirectUri } = await import('../server/connectors/oauth.js');
const { syncState } = await import('../server/connectors/client.js');
const { PROVIDERS, providersOfKind, vendorOf } = await import('../server/connectors/providers.js');
const ol = await import('../server/connectors/outlook.js');
const { SKILLS } = await import('../server/skills/index.js');

const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });
const fail = (status, body = {}) => ({ ok: false, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });

let calls = [];
const realFetch = globalThis.fetch;
function stub(handler) {
  calls = [];
  globalThis.fetch = async (url, opts = {}) => { calls.push({ url: String(url), opts }); return handler(String(url), opts); };
}
beforeEach(() => {
  globalThis.fetch = realFetch;
  db.exec("DELETE FROM inbox; DELETE FROM calendar; DELETE FROM sync_state; DELETE FROM secrets");
  db.exec("UPDATE integrations SET status='not_connected', last_error=NULL");
});
const connect = (provider) => {
  putSecret('oauth:' + provider, { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6, vendor: 'microsoft' });
  db.prepare("UPDATE integrations SET status='connected' WHERE id=?").run(provider);
};

test('the provider table knows both vendors and both kinds', () => {
  assert.deepEqual(providersOfKind('mail').sort(), ['gmail', 'outlook']);
  assert.deepEqual(providersOfKind('calendar').sort(), ['google_calendar', 'outlook_calendar']);
  assert.equal(vendorOf('outlook').id, 'microsoft');
  assert.equal(vendorOf('gmail').id, 'google');
  for (const id of Object.keys(PROVIDERS))
    assert.ok(db.prepare('SELECT 1 FROM integrations WHERE id=?').get(id), `${id} is missing from the Integration Centre`);
});

test('Microsoft consent is asked for with PKCE, offline_access and read-only scope', () => {
  const out = startAuth({ provider: 'outlook' });
  assert.equal(out.ok, true);
  const u = new URL(out.url);
  assert.match(u.origin + u.pathname, /login\.microsoftonline\.com/);
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('redirect_uri'), redirectUri());
  const scope = u.searchParams.get('scope');
  assert.match(scope, /Mail\.Read/);
  assert.match(scope, /offline_access/, 'without this there is no refresh token');
  assert.doesNotMatch(scope, /ReadWrite/, 'the default connect must stay read-only');
  assert.match(startAuth({ provider: 'outlook', write: true }).url, /Mail\.ReadWrite/);
});

test('a vendor with no client id explains what to register', () => {
  const saved = process.env.MS_CLIENT_ID;
  delete process.env.MS_CLIENT_ID;
  const out = startAuth({ provider: 'outlook' });
  assert.equal(out.ok, false);
  assert.match(out.detail, /MS_CLIENT_ID/);
  assert.match(out.detail, /api\/connect\/callback/);
  process.env.MS_CLIENT_ID = saved;
});

test('a Graph message maps to an inbox row, HTML stripped', () => {
  const row = ol.mailRow({
    id: 'AAA', conversationId: 'c1', subject: 'Invoice 42', isRead: false,
    from: { emailAddress: { name: 'Acme Billing', address: 'billing@acme.example' } },
    receivedDateTime: '2026-12-08T09:30:00Z',
    bodyPreview: 'preview text',
    body: { contentType: 'html', content: '<style>p{}</style><p>Payment of <b>500 QAR</b> is due.</p>' },
  });
  assert.equal(row.external_id, 'AAA');
  assert.equal(row.sender, 'Acme Billing <billing@acme.example>');
  assert.equal(row.body, 'Payment of 500 QAR is due.');
  assert.equal(row.labels, 'UNREAD');
  assert.equal(row.source, 'outlook');
  const plain = ol.mailRow({ id: 'B', body: { contentType: 'text', content: 'plain body' }, from: {} });
  assert.equal(plain.body, 'plain body');
  assert.equal(plain.sender, 'unknown');
  assert.equal(plain.subject, '(no subject)');
});

test('Graph events map to Asia/Qatar, with all-day kept but zero length', () => {
  const lecture = ol.eventRow({ id: 'e1', subject: 'Networks lecture',
    start: { dateTime: '2026-12-09T05:00:00.0000000', timeZone: 'UTC' },
    end: { dateTime: '2026-12-09T06:30:00.0000000', timeZone: 'UTC' },
    location: { displayName: 'Room B204' } });
  assert.equal(lecture.day, '2026-12-09');
  assert.equal(lecture.start_min, 8 * 60);
  assert.equal(lecture.end_min, 9 * 60 + 30);
  assert.equal(lecture.kind, 'class');
  assert.equal(lecture.notes, 'Room B204');
  assert.equal(lecture.fixed, 1);

  const allDay = ol.eventRow({ id: 'e2', subject: 'Eid holiday', isAllDay: true,
    start: { dateTime: '2026-12-14T00:00:00.0000000' }, end: { dateTime: '2026-12-16T00:00:00.0000000' } });
  assert.equal(allDay.kind, 'allday');
  assert.equal(allDay.end_min, 0);
  assert.equal(allDay.fixed, 0);

  const free = ol.eventRow({ id: 'e3', subject: 'Focus block', showAs: 'free',
    start: { dateTime: '2026-12-09T10:00:00Z' }, end: { dateTime: '2026-12-09T11:00:00Z' } });
  assert.equal(free.fixed, 0, 'an event marked free does not block the planner');
  assert.equal(ol.eventRow({ id: 'e4' }), null);
});

const graphMail = (id, subject, body) => ({
  id, conversationId: 't' + id, subject, receivedDateTime: new Date().toISOString(),
  from: { emailAddress: { name: 'S', address: `s${id}@example.test` } },
  body: { contentType: 'text', content: body }, bodyPreview: body, isRead: false,
});

test('Outlook mail reads a window once, then follows the delta link', async () => {
  connect('outlook');
  stub((url) => {
    if (url.includes('/delta?$deltatoken=latest')) return ok({ '@odata.deltaLink': 'https://graph.test/delta?token=D1' });
    if (url.includes('/messages?')) return ok({ value: [graphMail('m1', 'Invoice 42', 'payment due'), graphMail('m2', 'Lecture moved', 'room change')] });
    return fail(404);
  });
  const first = await ol.syncOutlookMail();
  assert.equal(first.ok, true);
  assert.equal(first.mode, 'full');
  assert.equal(first.new_messages, 2);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM inbox').get().c, 2);
  assert.equal(syncState('outlook').cursor, 'https://graph.test/delta?token=D1');
  assert.ok(first.triaged >= 2, 'the rules triage new mail with no model call');
  assert.ok(calls.some((c) => c.opts.headers?.prefer?.includes('UTC')), 'times are requested in UTC');

  // one new message and one deletion come back through the delta link
  stub((url) => {
    assert.match(url, /token=D1/, 'the second pass follows the stored cursor');
    return ok({
      value: [graphMail('m3', 'Urgent: proposal feedback today', 'Could you confirm today?'), { id: 'm2', '@removed': { reason: 'deleted' } }],
      '@odata.deltaLink': 'https://graph.test/delta?token=D2',
    });
  });
  const second = await ol.syncOutlookMail();
  assert.equal(second.mode, 'incremental');
  assert.equal(second.new_messages, 1);
  assert.equal(second.removed, 1);
  assert.equal(syncState('outlook').cursor, 'https://graph.test/delta?token=D2');
  const rows = db.prepare('SELECT external_id, category, urgency FROM inbox ORDER BY external_id').all();
  assert.deepEqual(rows.map((r) => r.external_id), ['m1', 'm3']);
  assert.equal(rows[1].urgency, 3);
});

test('Outlook mail follows paging before storing the cursor', async () => {
  connect('outlook');
  db.prepare("INSERT INTO sync_state (provider, cursor) VALUES ('outlook','https://graph.test/d?p=1')").run();
  stub((url) => (url.includes('p=1')
    ? ok({ value: [graphMail('p1', 'One', 'a')], '@odata.nextLink': 'https://graph.test/d?p=2' })
    : ok({ value: [graphMail('p2', 'Two', 'b')], '@odata.deltaLink': 'https://graph.test/d?token=END' })));
  const out = await ol.syncOutlookMail();
  assert.equal(out.new_messages, 2);
  assert.equal(syncState('outlook').cursor, 'https://graph.test/d?token=END');
});

test('Outlook calendar syncs, updates in place and honours removals', async () => {
  connect('outlook_calendar');
  stub(() => ok({
    value: [
      { id: 'e1', subject: 'Networks lecture', start: { dateTime: '2026-12-09T05:00:00Z' }, end: { dateTime: '2026-12-09T06:30:00Z' } },
      { id: 'e2', subject: 'Client call', start: { dateTime: '2026-12-09T13:00:00Z' }, end: { dateTime: '2026-12-09T13:45:00Z' } },
    ],
    '@odata.deltaLink': 'https://graph.test/cal?token=C1',
  }));
  const first = await ol.syncOutlookCalendar();
  assert.equal(first.updated, 2);
  assert.equal(syncState('outlook_calendar').cursor, 'https://graph.test/cal?token=C1');

  stub((url) => {
    assert.match(url, /token=C1/);
    return ok({ value: [
      { id: 'e1', subject: 'Networks lecture (moved)', start: { dateTime: '2026-12-09T06:00:00Z' }, end: { dateTime: '2026-12-09T07:30:00Z' } },
      { id: 'e2', '@removed': { reason: 'deleted' } },
    ], '@odata.deltaLink': 'https://graph.test/cal?token=C2' });
  });
  const second = await ol.syncOutlookCalendar();
  assert.equal(second.updated, 1);
  assert.equal(second.removed, 1);
  const rows = db.prepare('SELECT title, start_min FROM calendar').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].start_min, 9 * 60);
});

test('a Graph failure is recorded on the integration, not thrown', async () => {
  connect('outlook');
  stub(() => fail(403, { error: { code: 'ErrorAccessDenied' } }));
  const out = await ol.syncOutlookMail();
  assert.equal(out.ok, false);
  assert.match(syncState('outlook').last_error, /403/);
  assert.equal(db.prepare("SELECT status FROM integrations WHERE id='outlook'").get().status, 'error');
});

test('one sync skill covers every connected mail account, and says so when there are none', async () => {
  const none = await SKILLS.email_sync.run({ args: {} });
  assert.equal(none.ok, false);
  assert.match(none.error, /no_mail_account_connected/);
  assert.match(none.detail, /Integration Centre/);

  connect('outlook');
  stub((url) => (url.includes('$deltatoken=latest')
    ? ok({ '@odata.deltaLink': 'https://graph.test/delta?token=Z' })
    : ok({ value: [graphMail('s1', 'Hello', 'hi')] })));
  const out = await SKILLS.email_sync.run({ args: {} });
  assert.equal(out.ok, true);
  assert.deepEqual(Object.keys(out.providers), ['outlook'], 'only connected providers are called');
  assert.equal(out.providers.outlook.new_messages, 1);
});
