import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AIOS_DB = join(mkdtempSync(join(tmpdir(), 'aios-conn-')), 'test.db');
process.env.AIOS_TOKEN = 'test-token-that-is-long-enough-123';
process.env.AIOS_NO_LISTEN = '1';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';

const { db } = await import('../server/db.js');
const { putSecret, getSecret } = await import('../server/secrets.js');
const { startAuth, accessToken, redirectUri } = await import('../server/connectors/oauth.js');
const { gapi, syncState } = await import('../server/connectors/google.js');
const gmail = await import('../server/connectors/gmail.js');
const gcal = await import('../server/connectors/gcal.js');
const poller = await import('../server/connectors/poller.js');

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), headers: new Map() });
const fail = (status, body = {}) => ({
  ok: false, status, json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: () => null },
});

let calls = [];
const realFetch = globalThis.fetch;
function stub(handler) {
  calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET', body: opts.body });
    return handler(String(url), opts);
  };
}
beforeEach(() => {
  globalThis.fetch = realFetch;
  db.exec("DELETE FROM inbox; DELETE FROM calendar; DELETE FROM sync_state; DELETE FROM secrets");
  db.exec("UPDATE integrations SET status='not_connected', last_error=NULL");
  poller._reset();
});

// ---- credentials -----------------------------------------------------------
test('tokens round-trip through encryption and tampering is detected', () => {
  putSecret('oauth:test', { access_token: 'abc', refresh_token: 'r1' });
  assert.equal(getSecret('oauth:test').access_token, 'abc');
  const raw = db.prepare('SELECT data FROM secrets WHERE k=?').get('oauth:test').data;
  const bad = Buffer.from(raw); bad[0] ^= 0xff;
  db.prepare('UPDATE secrets SET data=? WHERE k=?').run(bad, 'oauth:test');
  assert.equal(getSecret('oauth:test').__error, 'undecryptable');
  assert.equal(getSecret('oauth:missing'), null);
});

test('the authorisation URL carries PKCE, state and the loopback redirect', () => {
  const out = startAuth({ provider: 'gmail' });
  assert.equal(out.ok, true);
  const u = new URL(out.url);
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(u.searchParams.get('code_challenge').length > 20);
  assert.ok(u.searchParams.get('state').length > 20);
  assert.equal(u.searchParams.get('redirect_uri'), redirectUri());
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.match(u.searchParams.get('scope'), /gmail\.readonly/);
  assert.match(redirectUri(), /^http:\/\/127\.0\.0\.1:\d+\/api\/connect\/google\/callback$/);
  assert.equal(startAuth({ provider: 'nope' }).ok, false);
});

test('an expired access token is refreshed once and the new one is stored', async () => {
  putSecret('oauth:gmail', { access_token: 'old', refresh_token: 'r1', expires_at: Date.now() - 1000, scope: 's' });
  stub((url) => (url.includes('oauth2.googleapis.com/token')
    ? ok({ access_token: 'fresh', expires_in: 3600 }) : fail(500)));
  assert.equal(await accessToken('gmail'), 'fresh');
  assert.equal(getSecret('oauth:gmail').access_token, 'fresh');
  assert.equal(getSecret('oauth:gmail').refresh_token, 'r1', 'the refresh token survives');
  // second call is served from storage, not from Google
  const before = calls.length;
  assert.equal(await accessToken('gmail'), 'fresh');
  assert.equal(calls.length, before);
});

test('an expired token with no refresh token asks for a reconnect', async () => {
  putSecret('oauth:gmail', { access_token: 'old', refresh_token: null, expires_at: Date.now() - 1000 });
  await assert.rejects(() => accessToken('gmail'), /reconnect/);
});

// ---- transport -------------------------------------------------------------
test('the API client retries 401 and 429, and surfaces hard failures', async () => {
  putSecret('oauth:gmail', { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 });
  let n = 0;
  stub(() => { n += 1; return n === 1 ? fail(401) : ok({ fine: true }); });
  assert.deepEqual(await gapi('gmail', 'https://example.test/x'), { fine: true });
  assert.equal(n, 2);

  n = 0;
  stub(() => { n += 1; return n < 3 ? fail(429) : ok({ late: true }); });
  assert.deepEqual(await gapi('gmail', 'https://example.test/y'), { late: true });

  stub(() => fail(403, { error: 'insufficient scope' }));
  await assert.rejects(() => gapi('gmail', 'https://example.test/z'), /google_403/);
});

// ---- gmail -----------------------------------------------------------------
test('a Gmail message maps to an inbox row, body first, snippet as fallback', () => {
  const row = gmail.toRow({
    id: 'm1', threadId: 'th1', internalDate: '1765000000000', labelIds: ['INBOX', 'UNREAD'],
    snippet: 'fallback text',
    payload: {
      mimeType: 'multipart/alternative',
      headers: [{ name: 'From', value: 'Dr Ali <ali@qu.edu.qa>' }, { name: 'Subject', value: 'Midterm' }],
      parts: [
        { mimeType: 'text/html', body: { data: b64('<b>ignore me</b>') } },
        { mimeType: 'multipart/related', parts: [{ mimeType: 'text/plain', body: { data: b64('The exam is on 2026-12-15.') } }] },
      ],
    },
  });
  assert.equal(row.external_id, 'm1');
  assert.equal(row.sender, 'Dr Ali <ali@qu.edu.qa>');
  assert.equal(row.body, 'The exam is on 2026-12-15.');
  assert.equal(row.labels, 'INBOX,UNREAD');
  assert.equal(row.source, 'gmail');
  const noBody = gmail.toRow({ id: 'm2', snippet: 'only a snippet', payload: { headers: [] } });
  assert.equal(noBody.body, 'only a snippet');
  assert.equal(noBody.subject, '(no subject)');
});

function gmailStub({ messages = [], history = [], historyId = '100' } = {}) {
  stub((url) => {
    if (url.includes('oauth2.googleapis.com/token')) return ok({ access_token: 'a', expires_in: 3600 });
    if (url.includes('/profile')) return ok({ historyId });
    if (url.includes('/history')) return ok({ history, historyId });
    if (url.includes('/messages/')) {
      const id = url.split('/messages/')[1].split('?')[0];
      return ok(messages.find((m) => m.id === id) || fail(404));
    }
    if (url.includes('/messages')) return ok({ messages: messages.map((m) => ({ id: m.id })) });
    return fail(404);
  });
}
const msg = (id, subject, body) => ({
  id, threadId: 't' + id, internalDate: String(Date.now()), snippet: subject,
  payload: { headers: [{ name: 'From', value: `s${id}@example.test` }, { name: 'Subject', value: subject }],
    mimeType: 'text/plain', body: { data: b64(body) } },
});

test('Gmail syncs fully once, then only what changed', async () => {
  putSecret('oauth:gmail', { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 });
  gmailStub({ messages: [msg('1', 'Invoice 7', 'payment due'), msg('2', 'Lecture moved', 'room change')], historyId: '500' });
  const first = await gmail.syncGmail();
  assert.equal(first.ok, true);
  assert.equal(first.mode, 'full');
  assert.equal(first.new_messages, 2);
  assert.equal(first.cursor, '500');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM inbox').get().c, 2);
  assert.ok(first.triaged >= 2, 'new mail is triaged by the rules, with no model');

  // nothing new: no message fetches at all
  gmailStub({ messages: [], history: [], historyId: '501' });
  const quiet = await gmail.syncGmail();
  assert.equal(quiet.mode, 'incremental');
  assert.equal(quiet.new_messages, 0);
  assert.equal(calls.filter((c) => c.url.includes('/messages/')).length, 0);

  // one new message arrives
  const fresh = msg('3', 'Proposal feedback', 'could you confirm today?');
  gmailStub({ messages: [fresh], history: [{ messagesAdded: [{ message: { id: '3' } }] }], historyId: '502' });
  const inc = await gmail.syncGmail();
  assert.equal(inc.new_messages, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM inbox').get().c, 3);
  assert.equal(syncState('gmail').cursor, '502');
  // the two already-known messages were not downloaded again
  assert.deepEqual(calls.filter((c) => c.url.includes('/messages/')).map((c) => c.url.split('/messages/')[1].split('?')[0]), ['3']);
});

test('an expired Gmail cursor falls back to one full re-read', async () => {
  putSecret('oauth:gmail', { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 });
  db.prepare("INSERT INTO sync_state (provider, cursor) VALUES ('gmail','1')").run();
  let historyCalls = 0;
  stub((url) => {
    if (url.includes('/history')) { historyCalls += 1; return fail(404); }
    if (url.includes('/profile')) return ok({ historyId: '900' });
    if (url.includes('/messages/')) return ok(msg('9', 'Hello', 'body'));
    if (url.includes('/messages')) return ok({ messages: [{ id: '9' }] });
    return fail(404);
  });
  const out = await gmail.syncGmail();
  assert.equal(historyCalls, 1);
  assert.equal(out.mode, 'full');
  assert.equal(syncState('gmail').cursor, '900');
});

test('a sync failure is recorded, not thrown at the queue', async () => {
  putSecret('oauth:gmail', { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 });
  stub(() => fail(403, { error: 'insufficientPermissions' }));
  const out = await gmail.syncGmail();
  assert.equal(out.ok, false);
  assert.match(out.error, /403/);
  assert.match(syncState('gmail').last_error, /403/);
  assert.equal(db.prepare("SELECT status FROM integrations WHERE id='gmail'").get().status, 'error');
});

// ---- calendar --------------------------------------------------------------
test('calendar events map to local Qatar time and sensible kinds', () => {
  const lecture = gcal.toRow({ id: 'a', summary: 'Database lecture', start: { dateTime: '2026-12-09T05:00:00Z' }, end: { dateTime: '2026-12-09T06:30:00Z' } });
  assert.equal(lecture.day, '2026-12-09');
  assert.equal(lecture.start_min, 8 * 60, '05:00Z is 08:00 in Asia/Qatar');
  assert.equal(lecture.end_min, 9 * 60 + 30);
  assert.equal(lecture.kind, 'class');
  assert.equal(lecture.fixed, 1);

  const allDay = gcal.toRow({ id: 'b', summary: 'Exam week', start: { date: '2026-12-14' }, end: { date: '2026-12-18' } });
  assert.equal(allDay.kind, 'allday');
  assert.equal(allDay.start_min, 0);
  assert.equal(allDay.end_min, 0, 'an all-day event must not swallow the whole day');
  assert.equal(allDay.fixed, 0);

  const overnight = gcal.toRow({ id: 'c', summary: 'Flight', start: { dateTime: '2026-12-09T20:30:00Z' }, end: { dateTime: '2026-12-10T02:00:00Z' } });
  assert.equal(overnight.end_min, 1439, 'an overnight event is clamped to its own day');
  assert.equal(gcal.toRow({ id: 'd', summary: 'Gym session', start: { dateTime: '2026-12-09T15:00:00Z' }, end: { dateTime: '2026-12-09T16:00:00Z' } }).kind, 'workout');
  assert.equal(gcal.toRow({ id: 'e' }), null);
});

test('calendar sync stores a sync token, updates in place and honours cancellations', async () => {
  putSecret('oauth:google_calendar', { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 });
  stub(() => ok({
    items: [
      { id: 'e1', summary: 'Lecture', start: { dateTime: '2026-12-09T05:00:00Z' }, end: { dateTime: '2026-12-09T06:30:00Z' } },
      { id: 'e2', summary: 'Client call', start: { dateTime: '2026-12-09T13:00:00Z' }, end: { dateTime: '2026-12-09T13:45:00Z' } },
    ],
    nextSyncToken: 'tok-1',
  }));
  const first = await gcal.syncCalendar();
  assert.equal(first.mode, 'full');
  assert.equal(first.updated, 2);
  assert.equal(syncState('google_calendar').cursor, 'tok-1');

  stub((url) => {
    assert.match(url, /syncToken=tok-1/, 'the second pass is incremental');
    return ok({ items: [
      { id: 'e1', summary: 'Lecture (moved)', start: { dateTime: '2026-12-09T06:00:00Z' }, end: { dateTime: '2026-12-09T07:30:00Z' } },
      { id: 'e2', status: 'cancelled' },
    ], nextSyncToken: 'tok-2' });
  });
  const second = await gcal.syncCalendar();
  assert.equal(second.updated, 1);
  assert.equal(second.removed, 1);
  const rows = db.prepare('SELECT title, start_min FROM calendar').all();
  assert.equal(rows.length, 1, 'the cancelled event is gone, the moved one is not duplicated');
  assert.equal(rows[0].title, 'Lecture (moved)');
  assert.equal(rows[0].start_min, 9 * 60);
});

test('an expired calendar sync token triggers exactly one full re-read', async () => {
  putSecret('oauth:google_calendar', { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 });
  db.prepare("INSERT INTO sync_state (provider, cursor) VALUES ('google_calendar','stale')").run();
  let gone = 0;
  stub((url) => {
    if (url.includes('syncToken=stale')) { gone += 1; return fail(410); }
    return ok({ items: [], nextSyncToken: 'tok-new' });
  });
  const out = await gcal.syncCalendar();
  assert.equal(gone, 1);
  assert.equal(out.mode, 'full');
  assert.equal(syncState('google_calendar').cursor, 'tok-new');
});

// ---- polling ---------------------------------------------------------------
test('polling backs off when nothing is arriving and speeds up when it is', () => {
  assert.equal(poller.intervalFor('gmail'), 5);
  for (let i = 0; i < 10; i++) poller.noteResult('gmail', 0);
  assert.equal(poller.intervalFor('gmail'), 60, 'a quiet mailbox is checked hourly, not every minute');
  poller.noteResult('gmail', 3);
  assert.equal(poller.intervalFor('gmail'), 5, 'real mail puts it back on the fast interval');
});

test('a disconnected connector is never polled', () => {
  assert.deepEqual(poller.pollTick(), []);
  db.prepare("UPDATE integrations SET status='connected' WHERE id='gmail'").run();
  assert.deepEqual(poller.pollTick(), ['gmail']);
  assert.deepEqual(poller.pollTick(), [], 'and not again until it is due');
  db.prepare("UPDATE integrations SET status='not_connected' WHERE id='gmail'").run();
});

// ---- the whole chain -------------------------------------------------------
test('synced calendar and mail feed the planner and the triage, end to end', async () => {
  const { buildPlan } = await import('../server/skills/planner.js');
  putSecret('oauth:google_calendar', { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 });
  putSecret('oauth:gmail', { access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 1e6 });

  stub(() => ok({
    items: [
      { id: 'c1', summary: 'Compiler Design lecture', start: { dateTime: '2026-12-09T05:00:00Z' }, end: { dateTime: '2026-12-09T06:30:00Z' } },
      { id: 'c2', summary: 'Exam week', start: { date: '2026-12-09' }, end: { date: '2026-12-13' } },
    ],
    nextSyncToken: 'tok',
  }));
  await gcal.syncCalendar();

  const plan = buildPlan({ day: '2026-12-09' });
  const lecture = plan.blocks.find((b) => b.title === 'Compiler Design lecture');
  assert.ok(lecture, 'the synced lecture is on the plan');
  assert.equal(lecture.fixed, true);
  for (const b of plan.blocks.filter((x) => !x.fixed))
    assert.ok(b.end_min <= lecture.start_min || b.start_min >= lecture.end_min, `${b.title.en} runs into the lecture`);
  assert.ok(plan.free_min > 240, 'the all-day "Exam week" entry did not swallow the day');

  gmailStub({ messages: [msg('p1', 'Urgent: proposal feedback today', 'Could you confirm the quote today?')], historyId: '77' });
  const sync = await gmail.syncGmail();
  assert.equal(sync.new_messages, 1);
  const row = db.prepare('SELECT category, urgency, needs_reply FROM inbox WHERE external_id=?').get('p1');
  assert.equal(row.category, 'business');
  assert.equal(row.urgency, 3, 'the rules caught the urgency with no model call');
  assert.equal(row.needs_reply, 1);
});
