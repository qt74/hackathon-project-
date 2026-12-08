import { TIERS, TIER_ORDER, MODES, config } from './config.js';
import { getSetting } from './db.js';
import { SKILLS } from './skills/index.js';
import { ROLE_BY_ID } from './roles.js';

export const currentMode = () => (MODES[getSetting('mode', config.defaultMode)] ? getSetting('mode', config.defaultMode) : 'eco');

/** Which providers are actually usable right now. No pretending. */
export function availability() {
  return {
    anthropic: Boolean(config.anthropicKey),
    ollama: Boolean(config.ollamaUrl && config.ollamaModel),
  };
}

const cap = (tier, maxTier) =>
  TIER_ORDER.indexOf(tier) <= TIER_ORDER.indexOf(maxTier) ? tier : maxTier;

/**
 * Complexity score (0-10) from cheap, deterministic signals only. No model
 * is asked "how hard is this?" — that would cost tokens to save tokens.
 */
export function complexity({ title = '', brief = '' } = {}) {
  const text = `${title} ${brief}`.toLowerCase();
  const len = text.length;
  let s = 0;
  if (len > 240) s += 1;
  if (len > 900) s += 2;
  const deep = /(?<![\p{L}])(strategy|strategic|compare|analy[sz]e|analysis|evaluate|why|architecture|design a|plan a|research|trade-?off|risk|refactor|debug|استراتيج|قارن|حلّل|تحليل|لماذا|خطة)(?![\p{L}])/;
  const code = /(?<![\p{L}])(code|function|api|bug|typescript|python|sql|repo|برمج|شيفرة)(?![\p{L}])/;
  const trivial = /(?<![\p{L}])(list|show|what time|remind|add|delete|status|اعرض|قائمة|ذكرني|أضف)(?![\p{L}])/;
  if (deep.test(text)) s += 4;
  if (code.test(text)) s += 3;
  if (trivial.test(text)) s -= 2;
  const steps = (text.match(/(?<![\p{L}])(then|after that|and also|ثم|وبعدها)(?![\p{L}])/g) || []).length;
  s += Math.min(steps, 3);
  return Math.max(0, Math.min(10, s));
}

/**
 * Pick the cheapest capable path for a task.
 * Returns { kind: 'deterministic' } when code can do the whole job — the
 * zero-token path — or { kind:'model', tier, model }.
 */
export function route(task) {
  const skill = SKILLS[task.skill];
  if (skill && skill.deterministic) return { kind: 'deterministic', skill: task.skill, tier: null, model: null };

  const mode = MODES[task.mode] || MODES[currentMode()] || MODES.eco;
  const role = ROLE_BY_ID.get(task.employee_id);
  const c = complexity(task);
  let want = c >= 7 ? 'large' : c >= 4 ? 'medium' : c >= 2 ? 'small' : 'local';
  // A role's declared tier is a floor for its own domain, never a ceiling-jump.
  if (role && TIER_ORDER.indexOf(role.tier) > TIER_ORDER.indexOf(want) && c >= 4) want = role.tier;
  let tier = cap(want, mode.maxTier);

  const av = availability();
  const usable = (t) => (TIERS[t].provider === 'ollama' ? av.ollama : av.anthropic);
  if (!usable(tier)) {
    // step down to local if available, else up to the first usable cloud tier
    const order = ['local', 'small', 'medium', 'large'];
    const alt = order.find((t) => usable(t) && TIER_ORDER.indexOf(t) <= TIER_ORDER.indexOf(mode.maxTier))
      ?? order.find((t) => usable(t));
    if (!alt) return { kind: 'unavailable', reason: 'no_model_configured', wanted: tier, complexity: c };
    tier = alt;
  }
  return { kind: 'model', tier, model: TIERS[tier].id, complexity: c, token_cap: mode.taskTokenCap };
}
