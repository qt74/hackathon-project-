'use client';

import React, { useState } from 'react';

import { patch, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Workflow, WorkflowRun } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import {
  Badge,
  Button,
  Card,
  CardHead,
  Cell,
  Empty,
  ErrorNote,
  Input,
  KeyValue,
  Loading,
  Note,
  PageHead,
  Row,
  StatusPill,
  Table,
  cx,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

interface WorkflowsPayload {
  scheduler_enabled: boolean;
  emergency_stop: boolean;
  workflows: Workflow[];
  recent_runs: WorkflowRun[];
  catalogue: Workflow['definition'][];
}

export default function WorkflowsPage() {
  const { t, formatMoney, formatNumber, formatDate } = useI18n();
  const wf = useApi<WorkflowsPayload>('/workflows', 20_000);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [caps, setCaps] = useState<Record<string, string>>({});

  const toggle = useAction((key: string, body: unknown) => patch(`/workflows/${key}`, body));
  const run = useAction((key: string, force: boolean) => post(`/workflows/${key}/run`, { force }));
  const scheduler = useAction((enabled: boolean) =>
    post(`/system/scheduler?enabled=${enabled ? 'true' : 'false'}`),
  );

  if (wf.loading && !wf.data) return <Loading />;
  if (!wf.data) return <ErrorNote error={wf.error} />;

  const w = wf.data;

  return (
    <>
      <PageHead
        title={t('nav.workflows')}
        subtitle="Five stateful graphs. Each node is a step with its own retries and its own log. Nothing runs on a schedule until you switch the scheduler on and enable that workflow."
        right={
          <div className="flex items-center gap-2">
            <Badge tone={w.scheduler_enabled ? 'good' : 'neutral'}>
              Scheduler {w.scheduler_enabled ? 'on' : 'off'}
            </Badge>
            <Button
              variant={w.scheduler_enabled ? 'ghost' : 'primary'}
              loading={scheduler.pending}
              onClick={async () => {
                await scheduler.run(!w.scheduler_enabled);
                wf.reload();
              }}
            >
              {w.scheduler_enabled ? 'Switch the scheduler off' : 'Switch the scheduler on'}
            </Button>
          </div>
        }
      />

      <ErrorNote error={wf.error || toggle.error || run.error || scheduler.error} />

      {w.emergency_stop ? (
        <div className="mb-5">
          <Note tone="critical">
            The emergency stop is engaged. No workflow and no tool will run until it is released in
            system settings.
          </Note>
        </div>
      ) : null}

      <div className="space-y-5">
        {w.workflows.map((f) => (
          <Card key={f.key}>
            <CardHead
              title={f.name}
              subtitle={f.description}
              right={
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="neutral">{f.cadence}</Badge>
                  {f.schedule_cron ? <Badge tone="neutral">{f.schedule_cron}</Badge> : null}
                  <Badge tone={f.enabled ? 'good' : 'neutral'}>
                    {f.enabled ? 'enabled' : 'disabled'}
                  </Badge>
                  <Button
                    size="sm"
                    onClick={async () => {
                      await toggle.run(f.key, { enabled: !f.enabled });
                      wf.reload();
                    }}
                  >
                    {f.enabled ? 'Disable' : 'Enable'}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={run.pending}
                    onClick={async () => {
                      await run.run(f.key, true);
                      wf.reload();
                    }}
                  >
                    <Icon name="play" size={14} />
                    {t('common.runNow')}
                  </Button>
                </div>
              }
            />

            {/* the graph, left to right */}
            <ol className="scrollbar-thin flex items-center gap-1 overflow-x-auto px-5 py-4">
              {f.definition.nodes.map((n, i) => (
                <li key={n.key} className="flex items-center gap-1">
                  <div
                    className={cx(
                      'min-w-[140px] rounded-xl border px-3 py-2',
                      n.key === f.definition.entry ? 'border-accent' : 'border-line',
                    )}
                  >
                    <p className="text-xs font-medium text-ink">{n.label}</p>
                    <p className="mt-0.5 text-[11px] text-ink-3">
                      {n.key}
                      {n.retries ? ` · ${n.retries} retr${n.retries === 1 ? 'y' : 'ies'}` : ''}
                    </p>
                  </div>
                  {i < f.definition.nodes.length - 1 ? (
                    <span className="text-ink-3" aria-hidden>
                      →
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>

            <div className="grid gap-4 border-t border-line px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
              <dl>
                <KeyValue label="Runs today">
                  {f.runs_today} / {f.max_runs_per_day}
                </KeyValue>
                <KeyValue label="Last run">{formatDate(f.last_run_at, true)}</KeyValue>
              </dl>
              <dl>
                <KeyValue label="Cost cap">{formatMoney(f.cost_cap_qar)}</KeyValue>
                <KeyValue label="Retry policy">{JSON.stringify(f.retry_policy)}</KeyValue>
              </dl>
              <dl>
                <KeyValue label="Notify on failure">
                  {f.notify.on_failure ? t('common.yes') : t('common.no')}
                </KeyValue>
                <KeyValue label="Notify on approval">
                  {f.notify.on_approval_required ? t('common.yes') : t('common.no')}
                </KeyValue>
              </dl>
              <form
                className="flex items-end gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  await toggle.run(f.key, { cost_cap_qar: Number(caps[f.key] ?? 0) });
                  wf.reload();
                }}
              >
                <label className="flex-1 text-xs text-ink-2">
                  <span className="mb-1 block">New cost cap (QAR)</span>
                  <Input
                    type="number"
                    min={0}
                    step={1}
                    value={caps[f.key] ?? ''}
                    onChange={(e) => setCaps({ ...caps, [f.key]: e.target.value })}
                    placeholder={String(f.cost_cap_qar)}
                  />
                </label>
                <Button type="submit" size="sm">
                  {t('common.save')}
                </Button>
              </form>
            </div>
          </Card>
        ))}
      </div>

      <div className="mt-5">
        <Card>
          <CardHead
            title="Recent runs"
            subtitle="Open a run to read its node log: what each step did, how long it took and what it cost."
          />
          {w.recent_runs.length ? (
            <Table head={['Workflow', t('common.status'), 'Trigger', 'Steps', t('common.cost'), 'When', '']}>
              {w.recent_runs.map((r) => {
                const parent = w.workflows.find((x) => x.id === r.workflow_id);
                return (
                  <React.Fragment key={r.id}>
                    <Row>
                      <Cell>{parent?.name ?? r.workflow_id.slice(0, 8)}</Cell>
                      <Cell>
                        <div className="flex items-center gap-1.5">
                          <StatusPill status={r.status} />
                          {r.error ? (
                            <span className="max-w-xs truncate text-xs text-ink-3" title={r.error}>
                              {r.error}
                            </span>
                          ) : null}
                        </div>
                      </Cell>
                      <Cell>
                        <span className="text-xs text-ink-2">
                          {r.trigger} · {r.triggered_by}
                        </span>
                      </Cell>
                      <Cell numeric>{r.steps}</Cell>
                      <Cell numeric>{formatMoney(r.cost_qar)}</Cell>
                      <Cell>
                        <span className="text-xs text-ink-2">{formatDate(r.created_at, true)}</span>
                      </Cell>
                      <Cell>
                        <Button size="sm" onClick={() => setOpenRun(openRun === r.id ? null : r.id)}>
                          {t('common.details')}
                        </Button>
                      </Cell>
                    </Row>
                    {openRun === r.id ? (
                      <tr className="border-b border-line">
                        <td colSpan={7} className="bg-surface-2 px-5 py-4">
                          <ol className="space-y-1.5">
                            {r.node_log.map((n, i) => (
                              <li key={i} className="flex flex-wrap items-center gap-2 text-xs">
                                <Badge tone={n.ok ? 'good' : 'critical'}>{n.ok ? 'ok' : 'failed'}</Badge>
                                <span className="font-medium text-ink">{n.label}</span>
                                <span className="text-ink-3">
                                  {n.node} · attempt {n.attempt} · {formatNumber(n.ms)} ms · spent{' '}
                                  {formatMoney(n.cost_so_far_qar)}
                                </span>
                                {n.error ? (
                                  <span className="text-[var(--status-critical)]">{n.error}</span>
                                ) : null}
                              </li>
                            ))}
                          </ol>
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </Table>
          ) : (
            <Empty>No runs yet.</Empty>
          )}
        </Card>
      </div>
    </>
  );
}
