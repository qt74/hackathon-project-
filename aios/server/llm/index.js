import { createHash } from 'node:crypto';
import { config, TIERS } from '../config.js';
import { db } from '../db.js';

const key = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 32);

function cacheGet(k) {
  const row = db.prepare('SELECT v, at, ttl_s FROM cache WHERE k = ?').get(k);
  if (!row) return null;
  if ((Date.now() - new Date(row.at + 'Z').getTime()) / 1000 > row.ttl_s) return null;
  return JSON.parse(row.v);
}
function cachePut(k, v, ttl = 86400) {
  db.prepare(`INSERT INTO cache (k,v,ttl_s) VALUES (?,?,?)
    ON CONFLICT(k) DO UPDATE SET v=excluded.v, at=datetime('now'), ttl_s=excluded.ttl_s`)
    .run(k, JSON.stringify(v), ttl);
}

async function anthropic({ model, system, messages, maxTokens }) {
  const res = await fetch(`${config.anthropicBase}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': config.anthropicKey,
      'anthropic-version': '2023-06-01',
    },
    // The system block is marked cacheable: it is identical across calls for
    // the same role, so repeat calls read it from the provider's cache.
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages,
    }),
    signal: AbortSignal.timeout(120000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body?.error?.message || `anthropic_${res.status}`);
    err.status = res.status;
    err.retryable = res.status === 429 || res.status >= 500;
    throw err;
  }
  return {
    text: (body.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim(),
    usage: body.usage || {},
    model: body.model || model,
  };
}

async function ollama({ model, system, messages, maxTokens }) {
  const res = await fetch(`${config.ollamaUrl.replace(/\/$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model, stream: false,
      options: { num_predict: maxTokens },
      messages: [{ role: 'system', content: system }, ...messages],
    }),
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) {
    const err = new Error(`ollama_${res.status}`);
    err.retryable = res.status >= 500;
    throw err;
  }
  const body = await res.json();
  return {
    text: (body.message?.content || '').trim(),
    usage: { input_tokens: body.prompt_eval_count || 0, output_tokens: body.eval_count || 0 },
    model,
  };
}

/**
 * One call. Identical calls inside the TTL are served from the local response
 * cache and reported with zero new tokens (cached: true) — never counted twice
 * in the ledger.
 */
export async function callModel({ tier, system, messages, maxTokens = 1024, cacheTtl = 3600 }) {
  const t = TIERS[tier];
  if (!t) throw new Error(`unknown_tier_${tier}`);
  const k = 'llm:' + key({ m: t.id, system, messages, maxTokens });
  const hit = cacheTtl > 0 ? cacheGet(k) : null;
  if (hit) return { ...hit, cached: true, usage: { input_tokens: 0, output_tokens: 0 } };

  const out = t.provider === 'ollama'
    ? await ollama({ model: t.id, system, messages, maxTokens })
    : await anthropic({ model: t.id, system, messages, maxTokens });
  if (cacheTtl > 0) cachePut(k, { text: out.text, model: out.model }, cacheTtl);
  return { ...out, cached: false };
}
