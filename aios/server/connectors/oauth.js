import { randomBytes, createHash } from 'node:crypto';
import { config } from '../config.js';
import { putSecret, getSecret, dropSecret } from '../secrets.js';
import { db } from '../db.js';
import { emit } from '../bus.js';
import { VENDORS, PROVIDERS, vendorOf, clientId, clientSecret } from './providers.js';

const b64url = (b) => Buffer.from(b).toString('base64url');
const pending = new Map();   // state -> { verifier, provider, scopes, at }

/**
 * Authorisation-code flow with PKCE for an installed application: consent
 * happens in the owner's browser and comes back to a loopback address this
 * process is already listening on. No credential leaves the machine.
 */
export function redirectUri() {
  const host = process.env.AIOS_REDIRECT_HOST || (config.host === '0.0.0.0' ? '127.0.0.1' : config.host);
  return `http://${host}:${config.port}/api/connect/callback`;
}

export function startAuth({ provider, write = false }) {
  const p = PROVIDERS[provider];
  if (!p) return { ok: false, error: 'unknown_provider', known: Object.keys(PROVIDERS) };
  const v = vendorOf(provider);
  const id = clientId(v.id);
  if (!id) {
    return { ok: false, error: 'client_not_configured',
      detail: `Set ${v.clientIdEnv} in .env, then register this redirect URI with ${v.name}: ${redirectUri()}. ${v.setup}` };
  }
  const scopes = [...p.scopes, ...(write ? p.writeScopes : []), ...(v.extraScopes || [])];
  const verifier = b64url(randomBytes(48));
  const state = b64url(randomBytes(24));
  pending.set(state, { verifier, provider, scopes, at: Date.now() });
  for (const [k, val] of pending) if (Date.now() - val.at > 10 * 60000) pending.delete(k);

  const url = new URL(v.auth);
  url.search = new URLSearchParams({
    client_id: id,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: scopes.join(' '),
    code_challenge: b64url(createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
    state,
    ...v.authParams,
  }).toString();
  return { ok: true, url: url.toString(), provider, vendor: v.id, scopes, redirect_uri: redirectUri() };
}

async function exchange(vendor, body) {
  const res = await fetch(VENDORS[vendor].token, {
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
  const v = vendorOf(p.provider);
  const tok = await exchange(v.id, {
    code,
    client_id: clientId(v.id),
    ...(clientSecret(v.id) ? { client_secret: clientSecret(v.id) } : {}),
    redirect_uri: redirectUri(),
    grant_type: 'authorization_code',
    code_verifier: p.verifier,
    ...(v.id === 'microsoft' ? { scope: p.scopes.join(' ') } : {}),
  });
  putSecret('oauth:' + p.provider, {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token || null,
    expires_at: Date.now() + (tok.expires_in || 3600) * 1000,
    scope: tok.scope || p.scopes.join(' '),
    vendor: v.id,
  });
  db.prepare("UPDATE integrations SET status='connected', scopes=?, last_check=datetime('now'), last_error=NULL WHERE id=?")
    .run(tok.scope || p.scopes.join(' '), p.provider);
  emit('integration', { message: `${p.provider} connected`, data: { provider: p.provider } });
  return { ok: true, provider: p.provider, has_refresh_token: Boolean(tok.refresh_token) };
}

/** A valid access token, refreshed when it is within a minute of expiry. */
export async function accessToken(provider) {
  const s = getSecret('oauth:' + provider);
  if (!s) throw Object.assign(new Error('not_connected'), { code: 'not_connected' });
  if (s.__error) throw Object.assign(new Error('stored credentials cannot be decrypted (AIOS_TOKEN changed?)'), { code: 'undecryptable' });
  if (s.expires_at - Date.now() > 60000) return s.access_token;
  if (!s.refresh_token) throw Object.assign(new Error('access token expired and no refresh token was issued; reconnect'), { code: 'needs_reconnect' });
  const v = vendorOf(provider);
  const tok = await exchange(v.id, {
    client_id: clientId(v.id),
    ...(clientSecret(v.id) ? { client_secret: clientSecret(v.id) } : {}),
    refresh_token: s.refresh_token,
    grant_type: 'refresh_token',
    ...(v.id === 'microsoft' ? { scope: s.scope } : {}),
  });
  const next = {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token || s.refresh_token,
    expires_at: Date.now() + (tok.expires_in || 3600) * 1000,
    scope: tok.scope || s.scope,
    vendor: v.id,
  };
  putSecret('oauth:' + provider, next);
  return next.access_token;
}

export async function disconnect(provider) {
  const v = vendorOf(provider);
  const s = getSecret('oauth:' + provider);
  if (v?.revoke && s && !s.__error && (s.refresh_token || s.access_token)) {
    try {
      await fetch(v.revoke, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: s.refresh_token || s.access_token }).toString(),
        signal: AbortSignal.timeout(15000),
      });
    } catch { /* best effort; the local copy goes either way */ }
  }
  dropSecret('oauth:' + provider);
  db.prepare("UPDATE integrations SET status='not_connected', scopes='', last_error=NULL WHERE id=?").run(provider);
  db.prepare('DELETE FROM sync_state WHERE provider = ?').run(provider);
  emit('integration', { message: `${provider} disconnected`, data: { provider, revoked: Boolean(v?.revoke) } });
  return { ok: true, revoked_with_vendor: Boolean(v?.revoke) };
}

export const SCOPES = Object.fromEntries(Object.entries(PROVIDERS).map(([k, p]) => [k, p.scopes]));
