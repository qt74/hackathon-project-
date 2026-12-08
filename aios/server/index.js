import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { config, ROOT } from './config.js';
import { db, getSetting } from './db.js';
import { routes, authorized, fullState } from './api/routes.js';
import { bus, emit, pruneEvents } from './bus.js';
import { startQueue, createTask } from './orchestrator.js';
import { local } from './time.js';
import { purgeExpired } from './memory.js';
import { finishAuth } from './connectors/oauth.js';
import { pollTick } from './connectors/poller.js';

const WEB = join(ROOT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
    "connect-src 'self'; manifest-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
};

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...SECURITY_HEADERS, ...headers,
  });
  res.end(data);
}

function match(method, pathname) {
  for (const [m, pattern, handler] of routes) {
    if (m !== method) continue;
    const pp = pattern.split('/'), up = pathname.split('/');
    if (pp.length !== up.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < pp.length; i++) {
      if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(up[i]);
      else if (pp[i] !== up[i]) { ok = false; break; }
    }
    if (ok) return { handler, params };
  }
  return null;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1_000_000) throw Object.assign(new Error('body_too_large'), { status: 413 });
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('bad_json'), { status: 400 }); }
}

// ---- server ---------------------------------------------------------------
const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname;

  if (path === '/api/health') return send(res, 200, { ok: true, up_s: Math.round(process.uptime()), tz: config.tz });

  // Google redirects the browser here with no Authorization header. The
  // one-time `state` value, which only this process issued, is the credential.
  if (path === '/api/connect/callback' || path === '/api/connect/google/callback') {
    const err = url.searchParams.get('error');
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    let out;
    if (err) out = { ok: false, error: err };
    else if (!code || !state) out = { ok: false, error: 'missing_code_or_state' };
    else out = await finishAuth({ code, state }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    const page = `<!doctype html><meta charset="utf-8"><title>${out.ok ? 'Connected' : 'Not connected'}</title>` +
      `<body style="font:16px system-ui;background:#0d1117;color:#e4e8ee;padding:3rem;text-align:center">` +
      `<h1>${out.ok ? 'Connected' : 'Not connected'}</h1><p>${out.ok ? `${out.provider} is linked.` + (out.has_refresh_token ? '' : ' No refresh token was issued — reconnect if syncing stops.') : String(out.error).replace(/[<>&]/g, '')}</p>` +
      `<p><a style="color:#d8bd78" href="/">Back to the office</a></p>`;
    return send(res, out.ok ? 200 : 400, page, { 'content-type': 'text/html; charset=utf-8' });
  }

  if (path.startsWith('/api/')) {
    if (!authorized(req, url)) return send(res, 401, { error: 'unauthorized', hint: 'Send Authorization: Bearer <AIOS_TOKEN>' });

    if (path === '/api/stream') {
      res.writeHead(200, {
        'content-type': 'text/event-stream', 'cache-control': 'no-store',
        connection: 'keep-alive', 'x-accel-buffering': 'no', ...SECURITY_HEADERS,
      });
      res.write(`event: state\ndata: ${JSON.stringify(fullState())}\n\n`);
      const onEvent = (ev) => res.write(`event: activity\ndata: ${JSON.stringify(ev)}\n\n`);
      bus.on('event', onEvent);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { bus.off('event', onEvent); clearInterval(ping); });
      return;
    }
    try {
      const m = match(req.method, path);
      if (!m) return send(res, 404, { error: 'no_such_endpoint' });
      const body = req.method === 'POST' || req.method === 'PUT' ? await readBody(req) : {};
      const out = await m.handler({ url, params: m.params, body, req });
      if (out && typeof out === 'object' && 'status' in out && 'body' in out) return send(res, out.status, out.body);
      return send(res, 200, out ?? { ok: true });
    } catch (err) {
      return send(res, err.status || 500, { error: String(err.message || err) });
    }
  }

  // static files
  if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' });
  const rel = path === '/' ? 'index.html' : normalize(path).replace(/^(\.\.[/\\])+/, '').replace(/^\//, '');
  const file = join(WEB, rel);
  if (!file.startsWith(WEB)) return send(res, 403, { error: 'forbidden' });
  try {
    const s = await stat(file);
    if (!s.isFile()) throw new Error('not_file');
    const data = await readFile(file);
    return send(res, 200, data, {
      'content-type': MIME[extname(file)] || 'application/octet-stream',
      'cache-control': extname(file) === '.html' ? 'no-store' : 'max-age=60',
    });
  } catch {
    return send(res, 404, 'Not found', { 'content-type': 'text/plain; charset=utf-8' });
  }
});

// ---- scheduler: fires jobs by the clock, costs nothing when nothing is due --
const dueSchedules = db.prepare('SELECT * FROM schedules WHERE enabled=1');
function scheduleTick() {
  if (getSetting('halted') === '1') return;
  const t = local();
  for (const s of dueSchedules.all()) {
    if (!s.days.split(',').includes(String(t.weekday))) continue;
    if (s.last_run_day === t.day) continue;
    if (t.minute < s.at_minute) continue;
    db.prepare('UPDATE schedules SET last_run_day=? WHERE id=?').run(t.day, s.id);
    try {
      createTask({
        title: s.title, brief: s.brief, employee_id: s.employee_id, skill: s.skill,
        priority: 4, idem_key: `${s.id}:${t.day}`,
      });
      emit('schedule', { employee_id: s.employee_id, message: `Scheduled: ${s.title}`, data: { id: s.id } });
    } catch (e) {
      emit('error', { message: `Schedule ${s.id} failed: ${e.message}` });
    }
  }
}

if (process.env.AIOS_NO_LISTEN !== '1') {
  if (!config.token) {
    console.error('\nAIOS_TOKEN is not set. Copy .env.example to .env and set a long random token.');
    console.error('The API refuses every request without it — by design.\n');
  }
  server.listen(config.port, config.host, () => {
    console.log(`Personal AI OS on http://${config.host}:${config.port}  (tz ${config.tz}, mode ${getSetting('mode')})`);
    emit('system', { message: 'Company online' });
  });
  startQueue(1000);
  setInterval(scheduleTick, 30000).unref();
  setInterval(() => { try { pollTick(); } catch (e) { emit('error', { message: `Poll failed: ${e.message}` }); } }, 60000).unref();
  setInterval(() => { pruneEvents(); purgeExpired(); }, 3600000).unref();
  scheduleTick();
  const shutdown = () => { emit('system', { message: 'Company offline' }); server.close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

export { server, scheduleTick };
