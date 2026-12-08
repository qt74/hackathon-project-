import { randomUUID } from 'node:crypto';
import { db, getSetting } from './db.js';

const STOP = new Set('the a an and or of to for in on with my me i is are be about please can you'.split(' '));
const words = (s) => String(s || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];

export function addMemory({ text, kind = 'fact', tags = '', confirmed = 0, source = 'owner', expires_at = null }) {
  const id = 'mem_' + randomUUID().slice(0, 8);
  db.prepare(`INSERT INTO memories (id, kind, text, tags, confirmed, source, expires_at)
    VALUES (?,?,?,?,?,?,?)`).run(id, kind, String(text).slice(0, 2000), tags, confirmed ? 1 : 0, source, expires_at);
  return id;
}
export const listMemories = () =>
  db.prepare('SELECT * FROM memories ORDER BY confirmed DESC, created_at DESC').all();
export const deleteMemory = (id) => db.prepare('DELETE FROM memories WHERE id = ?').run(id).changes > 0;
export const confirmMemory = (id, v = 1) =>
  db.prepare('UPDATE memories SET confirmed = ? WHERE id = ?').run(v ? 1 : 0, id).changes > 0;

export function purgeExpired() {
  return db.prepare("DELETE FROM memories WHERE expires_at IS NOT NULL AND expires_at < datetime('now')").run().changes;
}

/**
 * Retrieval, not dumping. Scores by keyword overlap + tag hit + confirmed
 * status, and returns at most `k` short lines — this is the whole reason a
 * request stays small no matter how much the system remembers.
 */
export function recall(query, { k = 6, tags = [] } = {}) {
  if (getSetting('memory_enabled') !== '1') return [];
  purgeExpired();
  const q = new Set(words(query).filter((w) => !STOP.has(w)));
  const tagSet = new Set(tags);
  const scored = [];
  for (const m of listMemories()) {
    const mw = new Set(words(m.text + ' ' + m.tags));
    let overlap = 0;
    for (const w of q) if (mw.has(w)) overlap += 1;
    const mTags = m.tags.split(',').map((t) => t.trim()).filter(Boolean);
    const tagHit = mTags.some((t) => tagSet.has(t)) ? 2 : 0;
    if (overlap === 0 && tagHit === 0) continue; // relevance first; status only breaks ties
    scored.push({ m, score: overlap * 2 + tagHit + (m.confirmed ? 1 : 0) });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, k).map(({ m }) => ({ id: m.id, kind: m.kind, text: m.text, confirmed: !!m.confirmed }));
}

/** Compact context block: facts the model may rely on, flagged by status. */
export function contextBlock(query, opts) {
  const hits = recall(query, opts);
  if (!hits.length) return '';
  return 'Known about the owner (confirmed = stated by them):\n' +
    hits.map((h) => `- [${h.confirmed ? 'confirmed' : 'unconfirmed'}] ${h.text}`).join('\n');
}
