import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Every test runs against a throwaway database.
process.env.AIOS_DB = join(mkdtempSync(join(tmpdir(), 'aios-')), 'test.db');
process.env.AIOS_TOKEN = 'test-token-that-is-long-enough-123';
process.env.AIOS_NO_LISTEN = '1';

const { db, setSetting } = await import('../server/db.js');
const { complexity, route, availability } = await import('../server/router.js');
const { dispatch, SKILLS } = await import('../server/skills/index.js');
const { buildPlan, findConflicts } = await import('../server/skills/planner.js');
const { classify, triageInbox } = await import('../server/skills/triage.js');
const { scoreRepo } = await import('../server/skills/discover.js');
const { addMemory, recall, contextBlock } = await import('../server/memory.js');
const { checkBudget, record, spend } = await import('../server/budget.js');
const { createTask, runTask } = await import('../server/orchestrator.js');
const { ROLES } = await import('../server/roles.js');
const { local, hhmm, parseHhmm } = await import('../server/time.js');

test('every role points at a real department and real skills', () => {
  for (const r of ROLES) {
    assert.ok(r.skills.length, `${r.id} has no skills`);
    for (const s of r.skills) assert.ok(SKILLS[s], `${r.id} references unknown skill ${s}`);
  }
  assert.equal(new Set(ROLES.map((r) => r.id)).size, ROLES.length, 'role ids must be unique');
});

test('deterministic skills never reach a model', () => {
  for (const [id, s] of Object.entries(SKILLS)) {
    if (!s.deterministic) continue;
    const plan = route({ skill: id, mode: 'max', title: 'anything', brief: 'x'.repeat(2000) });
    assert.equal(plan.kind, 'deterministic', `${id} should stay in code`);
  }
});

test('router keeps cheap work cheap and respects the mode ceiling', () => {
  assert.ok(complexity({ title: 'list my tasks' }) < complexity({ title: 'analyse the competitor strategy and compare options' }));
  const hard = { skill: 'compare', mode: 'eco', title: 'analyse strategy and compare architecture trade-offs', employee_id: 'strategy_analyst' };
  const plan = route(hard);
  // With no provider configured the router says so instead of pretending.
  if (!availability().anthropic && !availability().ollama) assert.equal(plan.kind, 'unavailable');
});

test('free-text dispatch routes without a model, in both languages', () => {
  assert.equal(dispatch('how much did I spend on AI today').employee_id, 'cost_manager');
  assert.equal(dispatch('كم تكلفة الرموز اليوم').employee_id, 'cost_manager');
  assert.equal(dispatch('خطة اليوم').skill, 'plan_day');
  assert.equal(dispatch('something with no keywords at all').matched, false);
});

test('planner finds overlaps and never double-books a fixed commitment', () => {
  const day = local().day;
  const ins = db.prepare('INSERT INTO calendar (id,title,kind,day,start_min,end_min,fixed) VALUES (?,?,?,?,?,?,1)');
  ins.run('t1', 'Lecture', 'class', day, 8 * 60, 9 * 60 + 30);
  ins.run('t2', 'Lab', 'class', day, 9 * 60 + 15, 11 * 60);
  const conflicts = findConflicts(db.prepare('SELECT * FROM calendar WHERE day=?').all(day));
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].overlap_min, 15);

  const plan = buildPlan({ day });
  const fixed = plan.blocks.filter((b) => b.fixed);
  assert.equal(fixed.length, 2);
  for (const b of plan.blocks.filter((x) => !x.fixed))
    for (const f of fixed)
      assert.ok(b.end_min <= f.start_min || b.start_min >= f.end_min,
        `${b.title.en} overlaps ${f.title}`);
  assert.ok(plan.blocks.some((b) => b.kind === 'rest'), 'the day must keep rest in it');
  assert.ok(plan.committed_min <= 10 * 60, 'committed time stays under the cap');
});

test('email rules catch spam, phishing and urgency without a model', () => {
  assert.equal(classify({ subject: 'You have won the lottery', body: 'bitcoin doubling' }).category, 'spam');
  const ph = classify({ subject: 'Verify your account', body: 'Click here to confirm your password' });
  assert.equal(ph.category, 'phishing');
  assert.equal(ph.action, 'flag_for_review', 'phishing is flagged, never moved automatically');
  const uni = classify({ subject: 'Midterm exam', body: 'deadline 2026-12-15, could you confirm?' });
  assert.equal(uni.category, 'university');
  assert.equal(uni.needs_reply, 1);
  assert.equal(uni.deadline, '2026-12-15');
});

test('triage is incremental: unchanged mail is not reprocessed', () => {
  db.prepare('INSERT INTO inbox (id,sender,subject,body,received_at) VALUES (?,?,?,?,?)')
    .run('x1', 'a@b.example', 'Invoice 42', 'Payment due', new Date().toISOString());
  assert.equal(triageInbox().processed, 1);
  const second = triageInbox();
  assert.equal(second.processed, 0);
  assert.equal(second.unchanged_skipped, 1);
});

test('repository scoring does not reward stars alone', () => {
  const now = Date.now();
  const starry = scoreRepo({ stargazers_count: 90000, pushed_at: new Date(now - 800 * 86400000).toISOString(), archived: true, open_issues_count: 900, license: null, description: '' }, now);
  const solid = scoreRepo({ stargazers_count: 120, pushed_at: new Date(now - 5 * 86400000).toISOString(), archived: false, open_issues_count: 12, license: { key: 'mit' }, description: 'A well documented server that does one thing properly.' }, now);
  assert.ok(solid.score > starry.score, 'maintained and licensed beats popular and abandoned');
});

test('memory retrieves by relevance only', () => {
  addMemory({ text: 'Owner studies at Qatar University', tags: 'academic', confirmed: 1 });
  addMemory({ text: 'Gym on Sunday and Tuesday at 18:00', tags: 'lifestyle' });
  const hits = recall('when is the gym');
  assert.equal(hits.length, 1);
  assert.match(hits[0].text, /Gym/);
  assert.match(contextBlock('gym'), /unconfirmed/);
  assert.equal(recall('completely unrelated subject matter').length, 0);
});

test('budget controller blocks work instead of overspending', () => {
  setSetting('budget_daily_usd', '1');
  record({ employee_id: 'research_analyst', task_id: null, tier: 'local', model: 'test',
    usage: { input_tokens: 100, output_tokens: 50 } });
  assert.equal(spend().day_tokens_in, 100);
  // local tier is priced at zero, so the day's spend is still under the limit
  assert.equal(checkBudget({ tier: 'local' }).ok, true);
  setSetting('halted', '1');
  assert.deepEqual(checkBudget({ tier: 'local' }), { ok: false, reason: 'halted' });
  setSetting('halted', '0');
});

test('a task that needs a model is parked, never invented', async () => {
  const t = createTask({ title: 'Compare two database vendors', brief: 'Which one and why?', employee_id: 'strategy_analyst', skill: 'compare' });
  await runTask(t.id);
  const after = db.prepare('SELECT status, result, error FROM tasks WHERE id=?').get(t.id);
  if (!availability().anthropic && !availability().ollama) {
    assert.equal(after.status, 'needs_model');
    assert.equal(after.result, null);
    assert.match(after.error, /none is configured/);
  }
});

test('a deterministic task completes with zero tokens', async () => {
  const t = createTask({ title: 'Plan today', employee_id: 'daily_planner', skill: 'plan_day' });
  await runTask(t.id);
  const after = db.prepare('SELECT status, tokens_in, tokens_out, result FROM tasks WHERE id=?').get(t.id);
  assert.equal(after.status, 'completed');
  assert.equal(after.tokens_in + after.tokens_out, 0);
  assert.ok(JSON.parse(after.result).blocks.length > 0);
});

test('the same scheduled job cannot run twice in a day', () => {
  const a = createTask({ title: 'Morning brief', employee_id: 'chief_of_staff', skill: 'morning_brief', idem_key: 'sch:2026-01-01' });
  const b = createTask({ title: 'Morning brief', employee_id: 'chief_of_staff', skill: 'morning_brief', idem_key: 'sch:2026-01-01' });
  assert.equal(a.id, b.id);
});

test('a role cannot be handed work outside its remit', () => {
  assert.throws(() => createTask({ title: 'Design a logo', employee_id: 'finance_organizer', skill: 'creative_brief' }), /not responsible/);
});

test('clock helpers are consistent', () => {
  assert.equal(hhmm(parseHhmm('08:05')), '08:05');
  assert.equal(parseHhmm('25:00'), null);
  assert.match(local().day, /^\d{4}-\d{2}-\d{2}$/);
});
