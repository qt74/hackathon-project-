import { Office } from './office.js';
import { STRINGS, t, lang, setLang, nameOf } from './i18n.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids.flat()) n.append(k?.nodeType ? k : document.createTextNode(String(k)));
  return n;
};
const fmt = (n, d = 2) => (n === null || n === undefined ? '—' : Number(n).toFixed(d));
const esc = (s) => String(s ?? '');

let TOKEN = localStorage.getItem('aios_token') || '';
let state = null, office = null, es = null, tab = 'office';

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    ...opts,
    headers: { authorization: 'Bearer ' + TOKEN, ...(opts.body ? { 'content-type': 'application/json' } : {}) },
  });
  if (res.status === 401) { lock(); throw new Error('unauthorized'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || res.status), { body });
  return body;
}
const post = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b || {}) });
const del = (p) => api(p, { method: 'DELETE' });

// ---- gate ------------------------------------------------------------------
function lock() {
  localStorage.removeItem('aios_token'); TOKEN = '';
  $('gate').hidden = false; $('app').hidden = true; es?.close();
}
$('gate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  TOKEN = $('tok').value.trim();
  try {
    await api('/state');
    localStorage.setItem('aios_token', TOKEN);
    $('gate').hidden = true; $('app').hidden = false;
    boot();
  } catch {
    $('gate-err').hidden = false;
    $('gate-err').textContent = 'That token was refused.';
  }
});

// ---- chrome ----------------------------------------------------------------
const TABS = ['office', 'day', 'tasks', 'approvals', 'cost', 'memory', 'integrations', 'settings'];
function paintChrome() {
  document.documentElement.lang = lang;
  document.documentElement.dir = STRINGS[lang].dir;
  $('company').textContent = t('company');
  $('activity-h').textContent = t('activity');
  $('ask-text').placeholder = t('ask');
  $('ask-btn').textContent = t('send');
  $('lang').textContent = lang === 'en' ? 'عربي' : 'EN';
  $('quiet').textContent = (office?.quiet ? '◴ ' : '◷ ') + t('quiet');
  $('gate-label').textContent = t('token_prompt');
  $('gate-help').textContent = t('token_help');
  $('halt').textContent = state?.halted ? t('resume') : t('stop');
  $('mode').replaceChildren(...(state?.modes || []).map((m) =>
    el('option', { value: m, selected: m === state?.mode }, t(m))));
  const tabsHost = $('tabs');
  tabsHost.replaceChildren(...TABS.map((id) => {
    const count = id === 'approvals' ? state?.counts?.approvals : id === 'tasks' ? state?.counts?.queued + state?.counts?.running : 0;
    const b = el('button', { role: 'tab', onclick: () => show(id) }, t(id));
    b.setAttribute('aria-selected', String(id === tab));
    if (count) b.append(el('span', { className: 'pill' }, count));
    return b;
  }));
  $('legend').replaceChildren(...['working', 'researching', 'designing', 'analyzing', 'waiting_approval', 'idle']
    .map((s) => el('span', {}, t(s))));
}

function show(id) {
  tab = id;
  for (const v of TABS) $('view-' + v).hidden = v !== id;
  paintChrome();
  if (id !== 'office') render(id);
}

$('lang').onclick = () => { setLang(lang === 'en' ? 'ar' : 'en'); location.reload(); };
$('mode').onchange = async (e) => { await post('/settings', { mode: e.target.value }); refresh(); };
$('halt').onclick = async () => { await post('/halt', { halted: !state.halted }); refresh(); };
$('quiet').onclick = () => { office.setQuiet(!office.quiet); paintChrome(); };
$('sheet-close').onclick = () => { $('sheet').hidden = true; };
$('sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') $('sheet').hidden = true; });
addEventListener('keydown', (e) => { if (e.key === 'Escape') $('sheet').hidden = true; });

$('ask').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('ask-text').value.trim();
  if (!text) return;
  $('ask-text').value = '';
  const out = await post('/chat', { text, lang });
  pushFeed(`→ ${nameOf(state.employees.find((x) => x.id === out.routed_to.employee_id)?.name) || out.routed_to.employee_id}: ${out.task.title}`);
  refresh();
});

// ---- live feed -------------------------------------------------------------
function pushFeed(msg, at = new Date()) {
  const li = el('li', {}, el('time', {}, at.toTimeString().slice(0, 5)), msg);
  $('feed').prepend(li);
  while ($('feed').children.length > 60) $('feed').lastChild.remove();
}

function stream() {
  es?.close();
  es = new EventSource('/api/stream?t=' + encodeURIComponent(TOKEN));
  es.addEventListener('state', (e) => { apply(JSON.parse(e.data)); });
  es.addEventListener('activity', (e) => {
    const ev = JSON.parse(e.data);
    if (ev.employee_id) office.pulse(ev.employee_id);
    pushFeed(ev.message, new Date(ev.at));
    // State-changing events are the only reason to re-read state.
    if (['task', 'employee', 'settings', 'approval', 'budget'].includes(ev.kind)) refresh();
  });
  es.onerror = () => { /* EventSource retries by itself */ };
}

let refreshTimer = null;
function refresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(async () => {
  try { apply(await api('/state')); } catch {}
}, 150); }

function apply(s) {
  state = s;
  office.setData({ departments: s.departments, employees: s.employees });
  $('stats').replaceChildren(
    stat(s.counts.running + s.counts.queued, t('tasks')),
    stat(s.counts.approvals, t('approvals')),
    stat(fmt(s.spend.day_qar, 2) + ' ' + s.currency, t('spend_today')),
    stat(s.spend.day_tokens_in + s.spend.day_tokens_out, t('tokens')),
  );
  $('halt-banner').hidden = !s.halted;
  $('halt-banner').textContent = t('halted');
  document.querySelector('.dot').classList.toggle('halted', s.halted);
  paintChrome();
  if (tab !== 'office') render(tab);
}
const stat = (v, label) => el('div', { className: 'stat' }, el('b', {}, v), el('span', {}, label));

// ---- employee sheet --------------------------------------------------------
async function openEmployee(id) {
  const e = await api('/employees/' + id);
  office.selected = id;
  const body = $('sheet-body');
  const perm = el('select', { onchange: async (ev) => { await post('/employees/' + id, { permission: ev.target.value }); } },
    ...['propose', 'act', 'none'].map((p) => el('option', { value: p, selected: e.permission === p }, t(p))));
  const assign = el('form', { className: 'inline', onsubmit: async (ev) => {
    ev.preventDefault();
    const text = ev.target.querySelector('input').value.trim();
    const skill = ev.target.querySelector('select').value;
    if (!text) return;
    await post('/tasks', { title: text.slice(0, 120), brief: text, employee_id: id, skill, lang, priority: 7 });
    $('sheet').hidden = true; refresh();
  } },
    el('input', { placeholder: t('assign'), 'aria-label': t('assign') }),
    el('select', {}, ...e.skills.map((s) => el('option', { value: s }, s))),
    el('button', { type: 'submit' }, '+'),
  );
  body.replaceChildren(
    el('h1', { id: 'sheet-title' }, `${nameOf(e.name)} — ${nameOf(e.title)}`),
    el('p', { className: 'muted' }, nameOf(e.persona)),
    el('div', { className: 'inline' },
      el('span', { className: 'tag ' + (e.state === 'error' ? 'bad' : e.state === 'idle' ? '' : 'ok') }, t(e.state)),
      el('span', { className: 'tag' }, `${t('tokens')}: ${e.usage.tin || 0}/${e.usage.tout || 0}`),
      el('span', { className: 'tag' }, `${e.usage.calls || 0} calls`),
      el('span', { className: 'tag' }, e.usage.cost === null ? 'cost n/a' : `${fmt((e.usage.cost || 0) * (state.spend.usd_qar), 3)} ${state.currency}`),
    ),
    el('h2', {}, t('duties')), el('p', {}, nameOf(e.duties)),
    el('h2', {}, t('skills')), el('p', { className: 'muted' }, e.skills.join(' · ')),
    el('h2', {}, t('tools')), el('p', { className: 'muted' }, e.tools.length ? e.tools.join(' · ') : '—'),
    el('h2', {}, t('permission')), perm,
    el('h2', {}, t('assign')), assign,
    el('div', { className: 'inline' },
      el('button', { onclick: async () => { await post('/employees/' + id, { state: e.state === 'paused' ? 'idle' : 'paused' }); $('sheet').hidden = true; refresh(); } },
        e.state === 'paused' ? t('resume') : t('pause')),
      el('button', { onclick: async () => { await post('/employees/' + id, { enabled: !e.enabled }); $('sheet').hidden = true; refresh(); } },
        e.enabled ? t('disable') : t('enable')),
    ),
    el('h2', {}, t('recent')),
    el('div', { className: 'rows' }, ...e.recent.map(taskRow)),
  );
  $('sheet').hidden = false;
}

function taskRow(task) {
  const cls = task.status === 'completed' ? 'ok' : task.status === 'error' ? 'bad'
    : task.status === 'needs_model' || task.status === 'blocked' || task.status === 'waiting_approval' ? 'warn' : '';
  return el('div', { className: 'row' },
    el('div', { className: 'grow' },
      el('div', {}, task.title),
      el('div', { className: 'muted' }, `${task.skill} · ${task.created_at}`),
    ),
    el('span', { className: 'tag ' + cls }, t(task.status) || task.status),
    (task.tokens_in + task.tokens_out) === 0 && task.status === 'completed'
      ? el('span', { className: 'tag zero' }, t('zero_token')) : '',
    el('button', { onclick: () => openTask(task.id) }, '↗'),
  );
}

async function openTask(id) {
  const task = await api('/tasks/' + id);
  $('sheet-body').replaceChildren(
    el('h1', { id: 'sheet-title' }, task.title),
    el('div', { className: 'inline' },
      el('span', { className: 'tag' }, t(task.status) || task.status),
      el('span', { className: 'tag' }, task.employee_id),
      el('span', { className: 'tag' }, task.skill),
      el('span', { className: 'tag' }, `${task.tokens_in}/${task.tokens_out} ${t('tokens')}`),
      task.tier ? el('span', { className: 'tag' }, task.tier) : '',
    ),
    task.error ? el('p', { className: 'err' }, task.error) : '',
    task.result ? el('pre', {}, typeof task.result.text === 'string' ? task.result.text : JSON.stringify(task.result, null, 2)) : '',
    el('div', { className: 'inline' },
      el('button', { onclick: async () => { await post(`/tasks/${id}/retry`); $('sheet').hidden = true; refresh(); } }, t('retry')),
      el('button', { onclick: async () => { await post(`/tasks/${id}/cancel`); $('sheet').hidden = true; refresh(); } }, t('cancel')),
    ),
  );
  $('sheet').hidden = false;
}

// ---- views -----------------------------------------------------------------
async function render(which) {
  const host = $('view-' + which);
  try {
    if (which === 'tasks') {
      const rows = await api('/tasks');
      host.replaceChildren(el('h2', {}, t('tasks')),
        rows.length ? el('div', { className: 'rows' }, ...rows.map(taskRow)) : el('p', { className: 'muted' }, t('no_tasks')));
    }
    if (which === 'approvals') {
      const rows = (await api('/approvals')).filter((a) => a.status === 'pending');
      host.replaceChildren(el('h2', {}, t('approvals')),
        rows.length ? el('div', { className: 'rows' }, ...rows.map((a) => el('div', { className: 'row' },
          el('div', { className: 'grow' }, el('div', {}, a.detail), el('div', { className: 'muted' }, `${a.action} · ${a.employee_id || ''}`)),
          el('button', { onclick: async () => { await post(`/approvals/${a.id}/decide`, { decision: 'approve' }); render('approvals'); refresh(); } }, t('approve')),
          el('button', { className: 'danger', onclick: async () => { await post(`/approvals/${a.id}/decide`, { decision: 'reject' }); render('approvals'); refresh(); } }, t('reject')),
        ))) : el('p', { className: 'muted' }, t('no_approvals')));
    }
    if (which === 'cost') {
      const c = await api('/cost');
      const bars = el('div', { className: 'bars' }, ...c.by_employee.slice(0, 12).map((r) => {
        const max = Math.max(...c.by_employee.map((x) => x.tokens_in + x.tokens_out), 1);
        return el('i', { style: `height:${Math.max(3, ((r.tokens_in + r.tokens_out) / max) * 100)}%`, title: `${nameOf(r.name)}: ${r.tokens_in + r.tokens_out}` });
      }));
      host.replaceChildren(
        el('h2', {}, t('cost')),
        el('div', { className: 'grid2' },
          card(t('spend_today'), `${fmt(c.today.qar)} ${c.currency}`, `${c.today.tokens_in} in / ${c.today.tokens_out} out`),
          card(t('spend_month'), `${fmt(c.month.qar)} ${c.currency}`, `limit ${fmt(c.limits.monthly_qar)} ${c.currency}`),
          card(t('mode'), t(c.mode), `USD→QAR ${c.usd_to_qar}`),
        ),
        bars,
        el('table', {}, el('tbody', {}, ...c.by_employee.map((r) => el('tr', {},
          el('td', {}, nameOf(r.name)), el('td', {}, r.calls), el('td', {}, r.tokens_in), el('td', {}, r.tokens_out),
          el('td', {}, r.cost_qar === null ? '—' : fmt(r.cost_qar, 3)))))),
        c.note ? el('p', { className: 'muted' }, c.note) : '',
      );
    }
    if (which === 'memory') {
      const rows = await api('/memories');
      host.replaceChildren(el('h2', {}, t('memory')),
        el('form', { className: 'inline', onsubmit: async (ev) => {
          ev.preventDefault();
          const i = ev.target.querySelector('input');
          if (!i.value.trim()) return;
          await post('/memories', { text: i.value.trim(), confirmed: true, tags: 'owner' });
          i.value = ''; render('memory');
        } }, el('input', { placeholder: t('add_memory'), 'aria-label': t('add_memory') }), el('button', { type: 'submit' }, '+')),
        el('div', { className: 'rows' }, ...rows.map((m) => el('div', { className: 'row' },
          el('div', { className: 'grow' }, m.text, el('div', { className: 'muted' }, `${m.kind} · ${m.tags || '—'}`)),
          el('span', { className: 'tag ' + (m.confirmed ? 'ok' : 'warn') }, t(m.confirmed ? 'confirmed' : 'unconfirmed')),
          el('button', { onclick: async () => { await post(`/memories/${m.id}/confirm`, { confirmed: !m.confirmed }); render('memory'); } }, t('confirm')),
          el('button', { className: 'danger', onclick: async () => { await del('/memories/' + m.id); render('memory'); } }, t('delete')),
        ))));
    }
    if (which === 'integrations') {
      const [i, conn] = await Promise.all([api('/integrations'), api('/connectors/status')]);
      const CONNECTABLE = conn.providers;
      const unconfigured = Object.values(conn.vendors).filter((v) => !v.client_configured);
      host.replaceChildren(el('h2', {}, t('integrations')),
        el('p', { className: 'muted' }, i.note),
        ...unconfigured.map((v) => el('p', { className: 'muted' },
          `${v.name}: ${t('vendor_setup')} ${v.client_id_env} — ${v.setup} ${t('redirect_uri')}: ${conn.redirect_uri}`)),
        el('div', { className: 'rows' }, ...i.integrations.map((x) => {
          const sync = conn.sync[x.id];
          const poll = conn.polling.find((p) => p.provider === x.id);
          const row = el('div', { className: 'row' },
            el('div', { className: 'grow' }, x.name,
              el('div', { className: 'muted' }, x.kind +
                (sync?.last_sync ? ` · ${t('last_sync')} ${sync.last_sync}` : '') +
                (poll ? ` · ${t('every')} ${poll.interval_min}m` : '')),
              sync?.last_error ? el('div', { className: 'err' }, sync.last_error) : ''),
            el('span', { className: 'tag ' + (x.status === 'connected' ? 'ok' : x.status === 'error' ? 'bad' : x.status === 'configured' ? 'warn' : '') },
              t(x.status) || x.status));
          if (CONNECTABLE[x.id]) {
            if (x.status === 'connected' || x.status === 'error') {
              row.append(
                el('button', { onclick: async () => { await post(`/connectors/${x.id}/sync`, {}); refresh(); setTimeout(() => render('integrations'), 2500); } }, t('sync_now')),
                el('button', { className: 'danger', onclick: async () => {
                  if (!confirm(t('disconnect_sure'))) return;
                  await post(`/connectors/${x.id}/disconnect`); render('integrations'); refresh();
                } }, t('disconnect')));
            } else {
              row.append(el('button', { onclick: async () => {
                const out = await api(`/connect/start?provider=${x.id}`).catch((e) => e.body);
                if (!out?.ok) { alert(out?.detail || out?.error || 'cannot start'); return; }
                open(out.url, '_blank', 'noopener');
              } }, t('connect')));
            }
          }
          return row;
        })));
    }
    if (which === 'day') {
      const [cal, brief] = await Promise.all([api('/calendar'), api('/tasks?status=completed')]);
      const plan = brief.find((x) => x.skill === 'plan_day' && x.result)?.result;
      host.replaceChildren(
        el('h2', {}, t('plan_today')),
        el('form', { className: 'inline', onsubmit: async (ev) => {
          ev.preventDefault();
          const [ti, f, to] = ev.target.querySelectorAll('input');
          if (!ti.value) return;
          await post('/calendar', { title: ti.value, from: f.value, to: to.value });
          ti.value = ''; await post('/tasks', { title: 'Rebuild plan', skill: 'plan_day', employee_id: 'daily_planner' });
          render('day'); refresh();
        } },
          el('input', { placeholder: 'Lecture / meeting', 'aria-label': 'title' }),
          el('input', { placeholder: '08:00', 'aria-label': 'from', value: '08:00' }),
          el('input', { placeholder: '09:30', 'aria-label': 'to', value: '09:30' }),
          el('button', { type: 'submit' }, '+')),
        plan ? el('div', { className: 'rows' }, ...plan.blocks.map((b) => el('div', { className: 'row' },
          el('span', { className: 'tag' }, `${b.from}–${b.to}`),
          el('div', { className: 'grow' }, nameOf(b.title)),
          b.fixed ? el('span', { className: 'tag warn' }, t('fixed')) : '')))
          : el('p', { className: 'muted' }, t('no_tasks')),
        plan?.conflicts?.length ? el('div', {},
          el('h2', {}, t('conflicts')),
          el('div', { className: 'rows' }, ...plan.conflicts.map((c) => el('div', { className: 'row' },
            el('span', { className: 'tag bad' }, `${c.overlap_min}m`),
            el('div', { className: 'grow' }, `${c.a.title} (${c.a.from}) ⇄ ${c.b.title} (${c.b.from})`))))) : '',
        plan ? el('p', { className: 'muted' }, `${t('free_time')}: ${plan.free_min} min`) : '',
        el('h2', {}, 'Calendar'),
        el('div', { className: 'rows' }, ...cal.map((c) => el('div', { className: 'row' },
          el('span', { className: 'tag' }, c.kind), el('div', { className: 'grow' }, c.title),
          el('button', { className: 'danger', onclick: async () => { await del('/calendar/' + c.id); render('day'); } }, '×')))),
      );
    }
    if (which === 'settings') {
      const s = await api('/settings');
      const f = el('form', { onsubmit: async (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(ev.target).entries());
        await post('/settings', {
          budget_daily_usd: d.daily, budget_monthly_usd: d.monthly, budget_task_usd: d.task,
          wake: d.wake, sleep: d.sleep, memory_enabled: d.mem === 'on',
        });
        render('settings'); refresh();
      } },
        el('div', { className: 'grid2' },
          field(t('budget_daily'), el('input', { name: 'daily', type: 'number', step: '0.1', value: s.daily_usd })),
          field(t('budget_monthly'), el('input', { name: 'monthly', type: 'number', step: '1', value: s.monthly_usd })),
          field(t('budget_task'), el('input', { name: 'task', type: 'number', step: '0.05', value: s.task_usd })),
          field(t('wake'), el('input', { name: 'wake', value: s.wake })),
          field(t('sleep'), el('input', { name: 'sleep', value: s.sleep })),
          field(t('memory_on'), el('input', { name: 'mem', type: 'checkbox', checked: s.memory_enabled })),
        ),
        el('button', { type: 'submit' }, t('save')),
      );
      const sched = await api('/schedules');
      host.replaceChildren(el('h2', {}, t('settings')), f,
        el('h2', {}, 'Scheduled work'),
        el('div', { className: 'rows' }, ...sched.map((x) => el('div', { className: 'row' },
          el('span', { className: 'tag' }, x.at), el('div', { className: 'grow' }, x.title, el('div', { className: 'muted' }, `${x.employee_id} · ${x.skill}`)),
          el('button', { onclick: async () => { await post(`/schedules/${x.id}/toggle`); render('settings'); } }, x.enabled ? t('disable') : t('enable'))))),
        el('p', { className: 'muted' }, state?.availability?.anthropic || state?.availability?.ollama ? '' : t('model_missing')),
      );
    }
  } catch (err) {
    host.replaceChildren(el('p', { className: 'err' }, String(err.message || err)));
  }
}
const card = (label, big, sub) => el('div', { className: 'stat' }, el('span', {}, label), el('b', {}, big), el('span', {}, sub || ''));
const field = (label, input) => el('div', {}, el('label', {}, label), input);

// ---- boot ------------------------------------------------------------------
async function boot() {
  office = new Office($('office'));
  office.onPick(openEmployee);
  window.__office = office; // handy for debugging and for the UI test
  office.start();
  apply(await api('/state'));
  // seed the feed with what already happened, then keep it live over SSE
  for (const ev of await api('/events?limit=40')) pushFeed(ev.message, new Date(ev.at));
  stream();
  show('office');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

paintChrome();
if (TOKEN) {
  api('/state').then(() => { $('gate').hidden = true; $('app').hidden = false; boot(); }).catch(() => lock());
}
