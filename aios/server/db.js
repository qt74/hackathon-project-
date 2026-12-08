import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.js';
import { ROLES } from './roles.js';

mkdirSync(dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'idle',
  activity TEXT,
  current_task_id TEXT,
  permission TEXT NOT NULL DEFAULT 'propose',
  tasks_done INTEGER NOT NULL DEFAULT 0,
  tasks_failed INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  brief TEXT NOT NULL DEFAULT '',
  employee_id TEXT,
  skill TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  priority INTEGER NOT NULL DEFAULT 5,
  progress INTEGER NOT NULL DEFAULT 0,
  lang TEXT NOT NULL DEFAULT 'en',
  mode TEXT NOT NULL DEFAULT 'eco',
  parent_id TEXT,
  idem_key TEXT UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  result TEXT,
  error TEXT,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL,
  tier TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  run_after TEXT
);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status, priority DESC, created_at);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  kind TEXT NOT NULL,
  employee_id TEXT,
  task_id TEXT,
  message TEXT NOT NULL DEFAULT '',
  data TEXT
);
CREATE INDEX IF NOT EXISTS events_at ON events(id DESC);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  employee_id TEXT,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  payload TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'fact',
  text TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '',
  confirmed INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS memories_tags ON memories(tags);

CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  day TEXT NOT NULL,
  employee_id TEXT,
  task_id TEXT,
  tier TEXT NOT NULL,
  model TEXT NOT NULL,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  tokens_cached INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL,
  note TEXT
);
CREATE INDEX IF NOT EXISTS ledger_day ON ledger(day);

CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS integrations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_connected',
  scopes TEXT NOT NULL DEFAULT '',
  last_check TEXT,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  skill TEXT NOT NULL,
  brief TEXT NOT NULL DEFAULT '',
  at_minute INTEGER NOT NULL,      -- minutes after local midnight
  days TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_day TEXT
);

CREATE TABLE IF NOT EXISTS calendar (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'event',   -- event|class|exam|assignment|workout|meal|rest|prayer
  day TEXT NOT NULL,                    -- YYYY-MM-DD local
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  fixed INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'owner',
  notes TEXT,
  external_id TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS calendar_day ON calendar(day);

CREATE TABLE IF NOT EXISTS inbox (
  id TEXT PRIMARY KEY,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  received_at TEXT NOT NULL,
  category TEXT,
  urgency INTEGER,
  needs_reply INTEGER NOT NULL DEFAULT 0,
  deadline TEXT,
  summary TEXT,
  summary_hash TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  external_id TEXT UNIQUE,
  thread_id TEXT,
  labels TEXT
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  amount_qar REAL NOT NULL,
  period TEXT NOT NULL DEFAULT 'monthly',  -- once|monthly|yearly
  category TEXT NOT NULL DEFAULT 'other',
  day TEXT
);

CREATE TABLE IF NOT EXISTS sync_state (
  provider TEXT PRIMARY KEY,
  cursor TEXT,
  last_sync TEXT,
  last_error TEXT,
  items INTEGER NOT NULL DEFAULT 0,
  full_syncs INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cache (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  ttl_s INTEGER NOT NULL DEFAULT 86400
);
`);

// Small forward migrations, so an existing database picks up new columns
// instead of silently missing them.
function ensureColumn(table, col, decl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${decl}`);
}
ensureColumn('inbox', 'external_id', 'external_id TEXT');
ensureColumn('inbox', 'thread_id', 'thread_id TEXT');
ensureColumn('inbox', 'labels', 'labels TEXT');
ensureColumn('calendar', 'external_id', 'external_id TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS inbox_external ON inbox(external_id) WHERE external_id IS NOT NULL');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS calendar_external ON calendar(external_id) WHERE external_id IS NOT NULL');

// ---- seeds -----------------------------------------------------------------
const insEmp = db.prepare(
  'INSERT INTO employees (id, permission) VALUES (?, ?) ON CONFLICT(id) DO NOTHING'
);
for (const r of ROLES) insEmp.run(r.id, r.autonomy);

const INTEGRATIONS = [
  ['gmail', 'Gmail', 'email'], ['outlook', 'Outlook mail', 'email'],
  ['outlook_calendar', 'Outlook Calendar', 'calendar'],
  ['google_calendar', 'Google Calendar', 'calendar'], ['apple_calendar', 'Apple Calendar', 'calendar'],
  ['google_drive', 'Google Drive', 'files'], ['notion', 'Notion', 'productivity'],
  ['github', 'GitHub', 'dev'], ['higgsfield', 'Higgsfield', 'creative'],
  ['canva', 'Canva', 'creative'], ['n8n', 'n8n', 'automation'],
  ['web_search', 'Web search', 'research'], ['ollama', 'Ollama (local models)', 'model'],
  ['anthropic', 'Anthropic API', 'model'],
];
const insInt = db.prepare(
  'INSERT INTO integrations (id, name, kind) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING'
);
for (const [id, name, kind] of INTEGRATIONS) insInt.run(id, name, kind);

export function getSetting(k, dflt = null) {
  const row = db.prepare('SELECT v FROM settings WHERE k = ?').get(k);
  return row ? row.v : dflt;
}
export function setSetting(k, v) {
  db.prepare('INSERT INTO settings (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v')
    .run(k, String(v));
}
if (getSetting('mode') === null) setSetting('mode', config.defaultMode);
if (getSetting('halted') === null) setSetting('halted', '0');
if (getSetting('budget_daily_usd') === null) setSetting('budget_daily_usd', '2');
if (getSetting('budget_monthly_usd') === null) setSetting('budget_monthly_usd', '40');
if (getSetting('budget_task_usd') === null) setSetting('budget_task_usd', '0.5');
if (getSetting('memory_enabled') === null) setSetting('memory_enabled', '1');

const defaultSchedules = [
  ['sch_morning', 'Morning brief', 'chief_of_staff', 'morning_brief', '', 6 * 60 + 30],
  ['sch_plan', 'Build today’s plan', 'daily_planner', 'plan_day', '', 6 * 60 + 45],
  ['sch_mail', 'Inbox triage', 'email_manager', 'email_triage', '', 7 * 60 + 30],
  ['sch_cost', 'Daily cost check', 'cost_manager', 'cost_report', '', 22 * 60],
];
const insSch = db.prepare(
  'INSERT INTO schedules (id,title,employee_id,skill,brief,at_minute) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING'
);
for (const s of defaultSchedules) insSch.run(...s);
