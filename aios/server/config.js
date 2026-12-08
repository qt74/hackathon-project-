// Central configuration. Everything here is read once at boot.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

// Minimal .env reader (no dependency). KEY=value, # comments, no interpolation.
function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[k] === undefined) process.env[k] = v;
  }
}
loadEnvFile(join(ROOT, '.env'));

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

export const config = {
  port: num(process.env.PORT, 8787),
  host: process.env.HOST || '127.0.0.1',
  token: process.env.AIOS_TOKEN || '',
  tz: process.env.AIOS_TZ || 'Asia/Qatar',
  currency: process.env.AIOS_CURRENCY || 'QAR',
  usdToQar: num(process.env.AIOS_USD_QAR, 3.64),
  dbPath: process.env.AIOS_DB || join(ROOT, 'data', 'aios.db'),
  defaultMode: process.env.AIOS_MODE || 'eco',
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicBase: process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com',
  ollamaUrl: process.env.OLLAMA_URL || '',
  ollamaModel: process.env.OLLAMA_MODEL || '',
};

// Model tiers. `id` is sent to the provider as-is.
// price = USD per 1M tokens. null means "not configured" — the ledger then
// records tokens with cost_usd = null rather than guessing a number.
export const TIERS = {
  local:  { id: config.ollamaModel || 'ollama', provider: 'ollama',    price: { in: 0, out: 0, cached: 0 } },
  small:  { id: 'claude-haiku-5-5',  provider: 'anthropic', price: null },
  medium: { id: 'claude-sonnet-5-5', provider: 'anthropic', price: null },
  large:  { id: 'claude-opus-5',     provider: 'anthropic', price: null },
};

// Operating modes: the ceiling on which tier the router may choose, and the
// per-task token allowance. ECO is the default.
export const MODES = {
  eco:       { maxTier: 'small',  taskTokenCap: 6000,   allowParallel: 1 },
  balanced:  { maxTier: 'medium', taskTokenCap: 20000,  allowParallel: 2 },
  performance:{ maxTier: 'large', taskTokenCap: 60000,  allowParallel: 3 },
  max:       { maxTier: 'large',  taskTokenCap: 200000, allowParallel: 4 },
};

export const TIER_ORDER = ['local', 'small', 'medium', 'large'];

export function priceFor(tierName) {
  const t = TIERS[tierName];
  return t && t.price ? t.price : null;
}

// Cost of one call in USD, or null when that model has no price configured.
export function costUsd(tierName, usage) {
  const p = priceFor(tierName);
  if (!p) return null;
  const inTok = (usage.input_tokens || 0) - (usage.cache_read_input_tokens || 0);
  return (
    (Math.max(inTok, 0) * (p.in || 0) +
      (usage.cache_read_input_tokens || 0) * (p.cached ?? p.in ?? 0) +
      (usage.output_tokens || 0) * (p.out || 0)) / 1e6
  );
}

export function toQar(usd) {
  return usd === null || usd === undefined ? null : usd * config.usdToQar;
}
