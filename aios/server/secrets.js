import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';

db.exec(`CREATE TABLE IF NOT EXISTS secrets (
  k TEXT PRIMARY KEY,
  iv BLOB NOT NULL,
  tag BLOB NOT NULL,
  data BLOB NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);

// OAuth tokens are encrypted at rest with a key derived from AIOS_TOKEN. Rotating
// that token therefore invalidates stored credentials — which is the behaviour
// you want from a stolen-laptop point of view, and is documented in the README.
let keyCache = null;
function key() {
  if (!config.token || config.token.length < 16)
    throw new Error('AIOS_TOKEN must be at least 16 characters before credentials can be stored');
  if (!keyCache) keyCache = scryptSync(config.token, 'aios-oauth-v1', 32);
  return keyCache;
}

export function putSecret(k, value) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  db.prepare(`INSERT INTO secrets (k, iv, tag, data) VALUES (?,?,?,?)
    ON CONFLICT(k) DO UPDATE SET iv=excluded.iv, tag=excluded.tag, data=excluded.data,
    updated_at=datetime('now')`).run(k, iv, c.getAuthTag(), data);
}

export function getSecret(k) {
  const row = db.prepare('SELECT iv, tag, data FROM secrets WHERE k = ?').get(k);
  if (!row) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(row.iv));
    d.setAuthTag(Buffer.from(row.tag));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(row.data)), d.final()]).toString('utf8'));
  } catch {
    // Wrong key (AIOS_TOKEN changed) or tampering. Say so; do not guess.
    return { __error: 'undecryptable' };
  }
}

export const hasSecret = (k) => !!db.prepare('SELECT 1 FROM secrets WHERE k = ?').get(k);
export const dropSecret = (k) => db.prepare('DELETE FROM secrets WHERE k = ?').run(k).changes > 0;
export const listSecretKeys = () => db.prepare('SELECT k, updated_at FROM secrets').all();
