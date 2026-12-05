'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { useState } from 'react';

import { patch, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentDetail } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import { StatTile } from '@/components/charts';
import {
  Badge,
  Button,
  Card,
  CardHead,
  Cell,
  Empty,
  ErrorNote,
  Field,
  Input,
  KeyValue,
  Loading,
  Note,
  PageHead,
  Row,
  StatusPill,
  Table,
  Tabs,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

type TabKey = 'prompt' | 'runs' | 'tasks' | 'contract';

export default function AgentDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const { t, locale, formatMoney, formatNumber, formatDate } = useI18n();
  const agent = useApi<AgentDetail>(`/agents/${slug}`, 15_000);
  const [tab, setTab] = useState<TabKey>('prompt');
  const [taskTitle, setTaskTitle] = useState('');

  const setStatus = useAction((status: string) => patch(`/agents/${slug}`, { status }));
  const setEnabled = useAction((enabled: boolean) => patch(`/agents/${slug}`, { enabled }));
  const createTask = useAction((title: string) =>
    post('/tasks', { title, agent: slug, run_now: true }),
  );

  if (agent.loading && !agent.data) return <Loading />;
  if (!agent.data) return <ErrorNote error={agent.error} />;

  const a = agent.data;

  return (
    <>
      <PageHead
        title={locale === 'ar' ? a.name_ar : a.name}
        subtitle={`${a.role_title} · ${a.department_key.toUpperCase()} · ${a.seniority}`}
        right={
          <div className="flex items-center gap-2">
            <StatusPill status={a.enabled ? a.status : 'disabled'} />
            <Button
              onClick={async () => {
                await setStatus.run(a.status === 'paused' ? 'idle' : 'paused');
                agent.reload();
              }}
            >
              <Icon name={a.status === 'paused' ? 'play' : 'pause'} size={15} />
              {a.status === 'paused' ? 'Resume' : 'Pause'}
            </Button>
            <Button
              variant={a.enabled ? 'ghost' : 'primary'}
              onClick={async () => {
                await setEnabled.run(!a.enabled);
                agent.reload();
              }}
            >
              {a.enabled ? 'Disable' : 'Enable'}
            </Button>
          </div>
        }
      />

      <ErrorNote error={agent.error || setStatus.error || setEnabled.error || createTask.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Runs" value={a.runs_total} hint={`${a.runs_failed} failed`} />
        <StatTile
          label="Success rate"
          value={a.success_rate_pct}
          unit="%"
          hint={a.success_rate_pct === null ? 'No runs yet' : undefined}
        />
        <StatTile
          label="Operating cost"
          value={a.cost_total_qar}
          unit="QAR"
          hint={a.cost_per_run_qar === null ? undefined : `${formatMoney(a.cost_per_run_qar)} per run`}
        />
        <StatTile label="Tokens" value={a.tokens_total} hint={`model preference: ${a.model_pref}`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHead
              title="Identity and contract"
              right={
                <Tabs
                  value={tab}
                  onChange={setTab}
                  options={[
                    { value: 'prompt', label: 'System prompt' },
                    { value: 'runs', label: 'Runs' },
                    { value: 'tasks', label: 'Tasks' },
                    { value: 'contract', label: 'Schemas' },
                  ]}
                />
              }
            />

            {tab === 'prompt' ? (
              <pre className="scrollbar-thin max-h-[32rem] overflow-auto whitespace-pre-wrap px-5 py-4 text-xs leading-relaxed text-ink-2">
                {a.system_prompt}
              </pre>
            ) : null}

            {tab === 'runs' ? (
              a.recent_runs.length ? (
                <Table head={['When', t('common.status'), 'Provider', 'Tokens', t('common.cost'), 'Summary']}>
                  {a.recent_runs.map((r) => (
                    <Row key={r.id}>
                      <Cell>
                        <span className="text-xs text-ink-2">{formatDate(r.created_at, true)}</span>
                      </Cell>
                      <Cell>
                        <div className="flex items-center gap-1.5">
                          <StatusPill status={r.status} />
                          {r.simulated ? <Badge tone="serious">offline engine</Badge> : null}
                        </div>
                      </Cell>
                      <Cell>
                        <span className="text-xs text-ink-2">{r.provider ?? '—'}</span>
                      </Cell>
                      <Cell numeric>{formatNumber(r.tokens_in + r.tokens_out)}</Cell>
                      <Cell numeric>{formatMoney(r.cost_qar)}</Cell>
                      <Cell>
                        <span className="text-xs text-ink-2">{r.error ?? r.summary ?? '—'}</span>
                      </Cell>
                    </Row>
                  ))}
                </Table>
              ) : (
                <Empty>No runs yet.</Empty>
              )
            ) : null}

            {tab === 'tasks' ? (
              a.recent_tasks.length ? (
                <Table head={[t('common.title'), t('common.status'), t('common.priority'), t('common.cost'), t('common.created')]}>
                  {a.recent_tasks.map((task) => (
                    <Row key={task.id}>
                      <Cell>{task.title}</Cell>
                      <Cell>
                        <StatusPill status={task.status} />
                      </Cell>
                      <Cell>
                        <span className="text-xs uppercase text-ink-2">{task.priority}</span>
                      </Cell>
                      <Cell numeric>{formatMoney(task.cost_actual_qar)}</Cell>
                      <Cell>
                        <span className="text-xs text-ink-2">{formatDate(task.created_at, true)}</span>
                      </Cell>
                    </Row>
                  ))}
                </Table>
              ) : (
                <Empty>No tasks assigned yet.</Empty>
              )
            ) : null}

            {tab === 'contract' ? (
              <div className="grid gap-4 px-5 py-4 md:grid-cols-2">
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-2">Input</p>
                  <pre className="scrollbar-thin max-h-72 overflow-auto rounded-xl bg-surface-2 p-3 text-xs text-ink-2">
                    {JSON.stringify(a.input_schema, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-2">Output</p>
                  <pre className="scrollbar-thin max-h-72 overflow-auto rounded-xl bg-surface-2 p-3 text-xs text-ink-2">
                    {JSON.stringify(a.output_schema, null, 2)}
                  </pre>
                </div>
              </div>
            ) : null}
          </Card>

          <Card>
            <CardHead
              title="Give this agent a task"
              subtitle="It runs immediately. Anything that spends money stops at an approval you grant."
            />
            <form
              className="flex flex-wrap items-end gap-2 px-5 py-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!taskTitle.trim()) return;
                await createTask.run(taskTitle.trim());
                setTaskTitle('');
                agent.reload();
              }}
            >
              <div className="min-w-[240px] flex-1">
                <Field label={t('common.title')}>
                  <Input
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="e.g. Explain why conversion fell last week"
                  />
                </Field>
              </div>
              <Button type="submit" variant="primary" loading={createTask.pending}>
                {t('common.runNow')}
              </Button>
            </form>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead title="KPIs" />
            <dl className="px-5 py-3">
              {a.kpis.map((k) => (
                <KeyValue key={k.key} label={k.label}>
                  <span className="text-xs text-ink-2">
                    {k.unit} · better {k.direction}
                  </span>
                </KeyValue>
              ))}
            </dl>
          </Card>

          <Card>
            <CardHead title="Responsibilities" />
            <ul className="space-y-2 px-5 py-4 text-sm text-ink-2">
              {a.responsibilities.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-ink-3">·</span>
                  {r}
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHead
              title="Tools it may call"
              subtitle="Anything not listed here is refused by the backend, not merely hidden."
            />
            <ul className="flex flex-wrap gap-1.5 px-5 py-4">
              {a.tools.map((tool) => (
                <li key={tool}>
                  <Badge tone="neutral">{tool}</Badge>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHead title="When it escalates to you" />
            <ul className="space-y-2 px-5 py-4 text-sm text-ink-2">
              {a.escalation.escalate_when.map((e, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-ink-3">·</span>
                  {e}
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHead title="Memory it can read" />
            <ul className="flex flex-wrap gap-1.5 px-5 py-4">
              {a.memory_scopes.map((m) => (
                <li key={m}>
                  <Badge tone="info">{m}</Badge>
                </li>
              ))}
            </ul>
          </Card>

          <Note>
            Retries: {a.max_retries} · temperature {a.temperature}. An agent may never change its
            own permissions or deploy code — those tools are refused for every agent.
          </Note>

          <Link href="/org" className="inline-block text-xs font-medium text-accent">
            ← {t('nav.org')}
          </Link>
        </div>
      </div>
    </>
  );
}
