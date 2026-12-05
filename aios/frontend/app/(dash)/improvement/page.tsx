'use client';

import React, { useState } from 'react';

import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Experiment, ImprovementFunnel, Weakness } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import { SegmentedBar, StatTile } from '@/components/charts';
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
  Select,
  StatusPill,
  Table,
  cx,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

interface ImprovementPayload {
  funnel: ImprovementFunnel;
  experiments: Experiment[];
  loop: string[];
}

const PRIORITY_TONE: Record<string, 'critical' | 'warning' | 'neutral'> = {
  p0: 'critical',
  p1: 'critical',
  p2: 'warning',
  p3: 'neutral',
};

export default function ImprovementPage() {
  const { t, formatMoney, formatNumber, formatDate } = useI18n();
  const imp = useApi<ImprovementPayload>('/improvement', 30_000);
  const weak = useApi<{ weaknesses: Weakness[]; required_fields: string[] }>('/weaknesses', 30_000);
  const [open, setOpen] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [cost, setCost] = useState<Record<string, string>>({});

  const approve = useAction((id: string, body: unknown) => post(`/weaknesses/${id}/approve`, body));
  const reject = useAction((id: string) => post(`/weaknesses/${id}/reject`, { note: 'Not now' }));
  const verify = useAction(() => post('/improvement/verify'));

  if (imp.loading && !imp.data) return <Loading />;

  const f = imp.data?.funnel;
  const rows = (weak.data?.weaknesses ?? []).filter(
    (w) => statusFilter === 'all' || w.status === statusFilter,
  );

  return (
    <>
      <PageHead
        title={t('nav.improvement')}
        subtitle="Observe → analyse → identify → research → recommend → prioritise → your approval → execute → measure → learn. A change is only an improvement once it is measured against its own baseline."
        right={
          <Button
            variant="primary"
            loading={verify.pending}
            onClick={async () => {
              await verify.run();
              imp.reload();
            }}
          >
            <Icon name="check" size={15} />
            Measure what shipped
          </Button>
        }
      />

      <ErrorNote error={imp.error || weak.error || approve.error || reject.error || verify.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Weaknesses on the books" value={f?.weaknesses_total ?? 0} />
        <StatTile label="Experiments run" value={f?.experiments_total ?? 0} />
        <StatTile label="Verified improvements" value={f?.verified_improvements ?? 0} />
        <StatTile
          label="Failed attempts"
          value={f?.failed_attempts ?? 0}
          higherIsBetter={false}
          hint="Kept on the record so the same idea is not retried blindly"
        />
      </div>

      <Card className="mb-5">
        <CardHead title="The loop" subtitle={f?.cycle_note} />
        <ol className="flex flex-wrap gap-1.5 px-5 py-4">
          {(imp.data?.loop ?? []).map((step, i) => (
            <li
              key={step}
              className="flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-ink-2"
            >
              <span className="tabular text-ink-3">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <CardHead
              title="Weaknesses"
              subtitle="Every one carries all ten required fields, or it is marked incomplete."
              right={
                <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">{t('common.all')}</option>
                  {['identified', 'approved', 'in_progress', 'implemented', 'measured', 'verified', 'rejected', 'failed'].map(
                    (s) => (
                      <option key={s} value={s}>
                        {s.replace(/_/g, ' ')}
                      </option>
                    ),
                  )}
                </Select>
              }
            />
            {rows.length ? (
              <ul className="divide-y divide-line">
                {rows.map((w) => (
                  <li key={w.id} className="px-5 py-4">
                    <button
                      className="flex w-full items-start justify-between gap-3 text-start"
                      onClick={() => setOpen(open === w.id ? null : w.id)}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink">{w.title}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-3">
                          <span>{w.dimension ?? 'general'}</span>
                          <span>impact {formatNumber(w.impact_score)}</span>
                          <span>effort {formatNumber(w.effort_score)}</span>
                          {w.owner_agent_slug ? <span>owner {w.owner_agent_slug}</span> : null}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge tone={PRIORITY_TONE[w.priority] ?? 'neutral'}>{w.priority}</Badge>
                        <StatusPill status={w.status} />
                        {!w.complete ? <Badge tone="warning">incomplete</Badge> : null}
                      </div>
                    </button>

                    {open === w.id ? (
                      <div className="mt-3 space-y-3 rounded-xl bg-surface-2 p-4 text-sm">
                        <Detail label="Description">{w.description}</Detail>
                        <Detail label="Evidence">
                          {w.evidence.length ? (
                            <ul className="space-y-1">
                              {w.evidence.map((e, i) => (
                                <li key={i} className="text-xs text-ink-2">
                                  {e.observation}
                                  {e.url ? (
                                    <a href={e.url} target="_blank" rel="noreferrer" className="ms-1 text-accent">
                                      source
                                    </a>
                                  ) : null}
                                  <span className="block text-ink-3">
                                    {e.kind} · {formatDate(e.observed_at)} · confidence{' '}
                                    {formatNumber(e.confidence)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-ink-3">none recorded</span>
                          )}
                        </Detail>
                        <Detail label="Compared with the competitor">{w.competitor_comparison}</Detail>
                        <Detail label="Business impact">{w.business_impact}</Detail>
                        <Detail label="Recommended solution">{w.recommended_solution}</Detail>
                        <Detail label="Expected measurable outcome">{w.expected_outcome}</Detail>
                        <Detail label="How it will be verified">
                          {w.verification_method}
                          {w.verification_metric ? ` (metric: ${w.verification_metric})` : ''}
                        </Detail>
                        <Detail label="Implementation cost">
                          {w.implementation_cost_qar === null
                            ? 'Not costed yet — you can set it when you approve.'
                            : formatMoney(w.implementation_cost_qar)}
                        </Detail>

                        {w.status === 'identified' ? (
                          <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
                            <label className="text-xs text-ink-2">
                              <span className="mb-1 block">Cost to implement (QAR)</span>
                              <Input
                                type="number"
                                min={0}
                                className="w-36"
                                value={cost[w.id] ?? ''}
                                onChange={(e) => setCost({ ...cost, [w.id]: e.target.value })}
                              />
                            </label>
                            <Button
                              variant="primary"
                              loading={approve.pending}
                              onClick={async () => {
                                await approve.run(w.id, {
                                  note: 'Approved from the improvement centre',
                                  implementation_cost_qar: cost[w.id] ? Number(cost[w.id]) : null,
                                });
                                weak.reload();
                                imp.reload();
                              }}
                            >
                              {t('common.approve')}
                            </Button>
                            <Button
                              variant="danger"
                              loading={reject.pending}
                              onClick={async () => {
                                await reject.run(w.id);
                                weak.reload();
                              }}
                            >
                              {t('common.reject')}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No weaknesses at this status.</Empty>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead title="Funnel" />
            <div className="space-y-4 px-5 py-4">
              {Object.keys(f?.weaknesses_by_status ?? {}).length ? (
                <SegmentedBar
                  segments={Object.entries(f!.weaknesses_by_status).map(([label, value], i) => ({
                    label: label.replace(/_/g, ' '),
                    value,
                    slot: i,
                  }))}
                />
              ) : (
                <Empty />
              )}
              <dl>
                {Object.entries(f?.experiments_by_verdict ?? {}).map(([k, v]) => (
                  <KeyValue key={k} label={`verdict: ${k}`}>
                    {v}
                  </KeyValue>
                ))}
                <KeyValue label="Inconclusive">{f?.inconclusive ?? 0}</KeyValue>
                <KeyValue label="Tasks opened">{f?.tasks_total ?? 0}</KeyValue>
              </dl>
            </div>
          </Card>

          <Card>
            <CardHead
              title="Experiments"
              subtitle="Baseline first, change second, measurement third."
            />
            {imp.data?.experiments.length ? (
              <ul className="divide-y divide-line">
                {imp.data.experiments.slice(0, 12).map((e) => (
                  <li key={e.id} className="px-5 py-3">
                    <p className="text-sm text-ink">{e.hypothesis}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                      <Badge
                        tone={
                          e.verdict === 'improved'
                            ? 'good'
                            : e.verdict === 'worse'
                              ? 'critical'
                              : e.verdict === 'pending'
                                ? 'neutral'
                                : 'warning'
                        }
                      >
                        {e.verdict}
                      </Badge>
                      {e.metric_key ? <span>{e.metric_key}</span> : null}
                      {e.baseline?.value !== null && e.baseline?.value !== undefined ? (
                        <span>baseline {formatNumber(e.baseline.value)}</span>
                      ) : (
                        <span>no baseline recorded</span>
                      )}
                      <span>{formatDate(e.started_at)}</span>
                    </p>
                    {e.learning ? (
                      <p className="mt-1 text-xs italic text-ink-2">{e.learning}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No experiments yet.</Empty>
            )}
          </Card>

          <Note>
            Required fields on every weakness: {(weak.data?.required_fields ?? []).join(', ')}.
          </Note>
        </div>
      </div>
    </>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">{label}</p>
      <div className={cx('mt-0.5 text-sm text-ink-2')}>{children || '—'}</div>
    </div>
  );
}
