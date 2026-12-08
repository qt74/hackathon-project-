import { accessToken } from './oauth.js';
import { db } from '../db.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One authenticated call to a connector's API, whichever vendor it belongs to.
 * Refreshes once on 401, backs off on 429 and 5xx, and gives up with a
 * readable error rather than a stack trace.
 */
export async function callApi(provider, url, { method = 'GET', body, headers = {}, retries = 3 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const token = await accessToken(provider);
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(45000),
      });
    } catch (e) {
      lastErr = Object.assign(new Error(`network: ${e.message}`), { retryable: true });
      await sleep(400 * 2 ** attempt);
      continue;
    }
    if (res.ok) return res.status === 204 ? {} : res.json();
    const text = await res.text().catch(() => '');
    if (res.status === 401 && attempt === 0) continue;             // token refreshed above
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || 500 * 2 ** attempt;
      lastErr = Object.assign(new Error(`http_${res.status}`), { retryable: true, status: res.status });
      await sleep(Math.min(wait, 8000));
      continue;
    }
    throw Object.assign(new Error(`http_${res.status}: ${text.slice(0, 200)}`), { status: res.status });
  }
  throw lastErr || new Error('api_unreachable');
}

/** Kept for the Google modules that were written against the old name. */
export const gapi = callApi;

export function syncState(provider) {
  return db.prepare('SELECT * FROM sync_state WHERE provider = ?').get(provider)
    || { provider, cursor: null, last_sync: null, last_error: null, items: 0, full_syncs: 0 };
}
export function saveSync(provider, { cursor, items = 0, error = null, full = false }) {
  db.prepare(`INSERT INTO sync_state (provider, cursor, last_sync, last_error, items, full_syncs)
    VALUES (?,?,datetime('now'),?,?,?)
    ON CONFLICT(provider) DO UPDATE SET
      cursor=COALESCE(excluded.cursor, sync_state.cursor),
      last_sync=excluded.last_sync, last_error=excluded.last_error,
      items=sync_state.items + excluded.items,
      full_syncs=sync_state.full_syncs + excluded.full_syncs`)
    .run(provider, cursor ?? null, error, items, full ? 1 : 0);
  db.prepare("UPDATE integrations SET last_check=datetime('now'), last_error=?, status=? WHERE id=?")
    .run(error, error ? 'error' : 'connected', provider);
}
