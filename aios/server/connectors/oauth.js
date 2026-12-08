import { randomBytes, createHash } from 'node:crypto';
import { config } from '../config.js';
import { putSecret, getSecret, dropSecret } from '../secrets.js';
import { db } from '../db.js';
import { emit } from '../bus.js';

const b64url = (b) => Buffer.from(b).toString('base64url');

/**
 * Google OAuth for an installed application: PKCE + a loopback redirect back
 * into this server. No client secret is required for the "Desktop app" client
 * type, and nothing is sent anywhere but Google.
 */
export const GOOGLE = {
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
};

export const SCOPES = {
  gmail: ['https://www.googleapis.com/auth/gmail.readonly'],
  // Opt-in, and still approval-gated: needed only to act on spam proposals.
  gmail_modify: ['https://www.googleapis.com/auth/gmail.modify'],
  google_calendar: ['https://www.googleapis.com/auth/calendar.readonly'],
};

const pending = new Map();   // state -> { verifier, provider, scopes, at }

export function redirectUri() {
  return `http://${config.host === '0.0.0.0' ? '127.0.0.1' : config.host}:${config.port}/api/connect/google/callback`;
}

export function startAuth({ provider, extraScopes = [] }) {
  const clientId = process.env.GOOGLE_CLIENT_ID || '';
  if (!clientId) {
    return { ok: false, error: 'google_client_not_configured',
      detail: 'Set GOOGLE_CLIENT_ID (and GOOGLE_CLIENT_SECRET if your client type requires one) in .env, with this redirect URI registered: ' + redirectUri() };
  }
  const scopes = [...(SCOPES[provider] || []), ...extraScopes];
  if (!scopes.length) return { ok: false, error: 'unknown_provider' };

  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash('sha256').update(verifier).digest());
  const state = b64url(randomBytes(24));
  pending.set(state, { verifier, provider, scopes, at: Date.now() });
  for (const [k, v] of pending) if (Date.now() - v.at > 10 * 60000) pending.delete(k);

  const url = new URL(GOOGLE.auth);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: scopes.join(' '),
    access_type: 'offline',
    prompt: 'consent',            // we need a refresh token on every connect
    include_granted_scopes: 'true',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  }).toString();
  return { ok: true, url: url.toString(), scopes, redirect_uri: redirectUri() };
}

async function exchange(body) {
  const res = await fetch(GOOGLE.token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error_description || json.error || `token_${res.status}`), { status: res.status });
  return json;
}

export async function finishAuth({ code, state }) {
  const p = pending.get(state);
  if (!p) return { ok: false, error: 'unknown_or_expired_state' };
  pending.delete(state);
  const tok = await exchange({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID || '',
    ...(process.env.GOOGLE_CLIENT_SECRET ? { client_secret: process.env.GOOGLE_CLIENT_SECRET } : {}),
    redirect_uri: redirectUri(),
    grant_type: 'authorization_code',
    code_verifier: p.verifier,
  });
  putSecret('oauth:' + p.provider, {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token || null,
    expires_at: Date.now() + (tok.expires_in || 3600) * 1000,
    scope: tok.scope || p.scopes.join(' '),
  });
  db.prepare("UPDATE integrations SET status='connected', scopes=?, last_check=datetime('now'), last_error=NULL WHERE id=?")
    .run(tok.scope || p.scopes.join(' '), p.provider);
  emit('integration', { message: `${p.provider} connected`, data: { provider: p.provider } });
  return { ok: true, provider: p.provider, has_refresh_token: Boolean(tok.refresh_token) };
}

/** A valid access token, refreshing when it is within a minute of expiry. */
export async function accessToken(provider) {
  const s = getSecret('oauth:' + provider);
  if (!s) throw Object.assign(new Error('not_connected'), { code: 'not_connected' });
  if (s.__error) throw Object.assign(new Error('stored credentials cannot be decrypted (AIOS_TOKEN changed?)'), { code: 'undecryptable' });
  if (s.expires_at - Date.now() > 60000) return s.access_token;
  if (!s.refresh_token) throw Object.assign(new Error('access token expired and no refresh token was issued; reconnect'), { code: 'needs_reconnect' });
  const tok = await exchange({
    client_id: process.env.GOOGLE_CLIENT_ID || '',
    ...(process.env.GOOGLE_CLIENT_SECRET ? { client_secret: process.env.GOOGLE_CLIENT_SECRET } : {}),
    refresh_token: s.refresh_token,
    grant_type: 'refresh_token',
  });
  const next = {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token || s.refresh_token,
    expires_at: Date.now() + (tok.expires_in || 3600) * 1000,
    scope: tok.scope || s.scope,
  };
  putSecret('oauth:' + provider, next);
  return next.access_token;
}

export async function disconnect(provider) {
  const s = getSecret('oauth:' + provider);
  if (s && !s.__error && (s.refresh_token || s.access_token)) {
    try {
      await fetch(GOOGLE.revoke, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: s.refresh_token || s.access_token }).toString(),
        signal: AbortSignal.timeout(15000),
      });
    } catch { /* revoking is best effort; the local copy goes either way */ }
  }
  dropSecret('oauth:' + provider);
  db.prepare("UPDATE integrations SET status='not_connected', scopes='', last_error=NULL WHERE id=?").run(provider);
  db.prepare('DELETE FROM sync_state WHERE provider = ?').run(provider);
  emit('integration', { message: `${provider} disconnected`, data: { provider } });
  return { ok: true };
}

export const _test = { pending, exchange };
