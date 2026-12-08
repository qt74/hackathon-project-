import { db } from '../db.js';

const CACHE_TTL = 6 * 3600;

function cached(key) {
  const row = db.prepare('SELECT v, at, ttl_s FROM cache WHERE k = ?').get(key);
  if (!row) return null;
  const age = (Date.now() - new Date(row.at + 'Z').getTime()) / 1000;
  return age > row.ttl_s ? null : JSON.parse(row.v);
}
function put(key, value, ttl = CACHE_TTL) {
  db.prepare(`INSERT INTO cache (k,v,ttl_s) VALUES (?,?,?)
    ON CONFLICT(k) DO UPDATE SET v=excluded.v, ttl_s=excluded.ttl_s, at=datetime('now')`)
    .run(key, JSON.stringify(value), ttl);
}

/**
 * Score a repository on things that actually matter for adopting it.
 * Stars are capped at 2 of 18 points on purpose.
 */
export function scoreRepo(r, now = Date.now()) {
  const pushedDaysAgo = (now - new Date(r.pushed_at || 0).getTime()) / 86400000;
  const permissive = ['mit', 'apache-2.0', 'bsd-3-clause', 'bsd-2-clause', 'isc', 'mpl-2.0'];
  const lic = (r.license?.key || '').toLowerCase();
  const parts = {
    maintained: pushedDaysAgo < 60 ? 5 : pushedDaysAgo < 180 ? 3 : pushedDaysAgo < 365 ? 1 : 0,
    documented: (r.description || '').length > 40 ? 2 : 0,
    has_license: lic ? 2 : 0,
    license_permissive: permissive.includes(lic) ? 2 : 0,
    adoption: r.stargazers_count > 2000 ? 2 : r.stargazers_count > 200 ? 1 : 0,
    issues_tractable: r.open_issues_count < 80 ? 2 : 0,
    not_archived: r.archived ? 0 : 2,
    small_enough: (r.size || 0) < 60000 ? 1 : 0,
  };
  const score = Object.values(parts).reduce((a, b) => a + b, 0);
  return { score, max: 18, parts };
}

/**
 * Search GitHub for candidate capabilities. Read-only, cached, unauthenticated
 * (GitHub allows a small number of anonymous searches per minute). Nothing is
 * downloaded, nothing is executed, nothing is installed — the output is a
 * scored shortlist for the owner to approve.
 */
export async function discoverSkills({ query = 'mcp server', limit = 8 } = {}) {
  const key = `gh:${query}:${limit}`;
  const hit = cached(key);
  if (hit) return { ...hit, cached: true };
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query + ' in:name,description,readme')}&sort=updated&per_page=${Math.min(limit, 20)}`;
  let res;
  try {
    res = await fetch(url, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'personal-ai-os' },
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    return { ok: false, error: 'network_unavailable', detail: String(e.message || e), candidates: [] };
  }
  if (!res.ok) return { ok: false, error: `github_${res.status}`, candidates: [] };
  const body = await res.json();
  const candidates = (body.items || []).map((r) => {
    const s = scoreRepo(r);
    return {
      full_name: r.full_name, url: r.html_url, description: r.description,
      stars: r.stargazers_count, pushed_at: r.pushed_at,
      license: r.license?.spdx_id || null, archived: !!r.archived,
      score: s.score, score_max: s.max, score_parts: s.parts,
      verdict: s.score >= 13 ? 'worth_reviewing' : s.score >= 9 ? 'maybe' : 'skip',
    };
  }).sort((a, b) => b.score - a.score);
  const out = {
    ok: true, query, candidates, tokens_used: 0,
    next_step: 'Nothing was installed. Reviewing the source, dependencies and permissions comes before any install, and the install itself needs your approval.',
  };
  put(key, out);
  return out;
}
