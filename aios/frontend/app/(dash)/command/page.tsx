'use client';

import Link from 'next/link';
import React from 'react';

import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Assessment, MetricsPayload, SystemStatus } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import { BarChart, ChartCard, ScoreMeter, StatTile } from '@/components/charts';
import {
  Badge,
  Button,
  Card,
  CardHead,
  Empty,
  ErrorNote,
  KeyValue,
  Loading,
  Note,
  PageHead,
  StatusPill,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

const SEVERITY_TONE: Record<string, 'critical' | 'serious' | 'warning' | 'neutral'> = {
  critical: 'critical',
  high: 'critical',
  medium: 'warning',
  low: 'neutral',
};

const HEADLINE_METRICS = ['revenue', 'gross_margin', 'csat', 'in_stock_rate'] as const;

export default function CommandCentre() {
  const { t, formatMoney, formatNumber, formatDate, locale } = useI18n();
  const assess = useApi<Assessment>('/brain/assessment', 60_000);
  const metrics = useApi<MetricsPayload>('/metrics', 60_000);
  const status = useApi<SystemStatus>('/system/status', 60_000);

  const cycle = useAction(() => post('/brain/cycle'));

  if (assess.loading && !assess.data) return <Loading />;

  const a = assess.data;
  const snap = metrics.data?.snapshot ?? {};
  const flags = a?.health.flags ?? [];
  const behind = (a?.objectives ?? []).filter((o) => o.status === 'behind');

  return (
    <>
      <PageHead
        title={t('nav.command')}
        subtitle={
          a
            ? `Assessed ${formatDate(a.assessed_at, true)} · every figure below is computed from this business's own data.`
            : undefined
        }
        right={
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              loading={cycle.pending}
              onClick={async () => {
                await cycle.run();
                assess.reload();
                metrics.reload();
              }}
            >
              <Icon name="brain" size={15} />
              Run a brain cycle
            </Button>
            <Button onClick={() => { assess.reload(); metrics.reload(); status.reload(); }}>
              <Icon name="refresh" size={15} />
              {t('common.refresh')}
            </Button>
          </div>
        }
      />

      <ErrorNote error={assess.error || cycle.error} />

      {status.data?.configured_providers.length === 0 ? (
        <div className="mb-5">
          <Card className="p-4">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 text-[var(--status-serious)]">
                <Icon name="alert" size={18} />
              </span>
              <div>
                <p className="text-sm font-semibold text-ink">{t('offline.title')}</p>
                <p className="mt-1 max-w-3xl text-sm text-ink-2">{t('offline.body')}</p>
                <Link href="/settings" className="mt-2 inline-block text-xs font-medium text-accent">
                  {t('nav.settings')} →
                </Link>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {/* headline figures */}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {HEADLINE_METRICS.map((key) => {
          const m = snap[key];
          return (
            <StatTile
              key={key}
              label={key.replace(/_/g, ' ')}
              value={m?.value ?? null}
              unit={m?.unit ?? undefined}
              delta={m?.change_pct ?? null}
              deltaLabel="% vs prior period"
              quality={m?.data_quality}
              hint={m ? undefined : t('common.unavailable')}
            />
          );
        })}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        {/* what needs you */}
        <Card className="xl:col-span-2">
          <CardHead
            title="What needs attention"
            subtitle="Flags the brain raised from the data, each with the evidence behind it and the agent that owns it."
            right={<Badge tone={flags.length ? 'warning' : 'good'}>{flags.length}</Badge>}
          />
          {flags.length ? (
            <ul className="divide-y divide-line">
              {flags.slice(0, 7).map((f, i) => (
                <li key={i} className="flex items-start gap-3 px-5 py-3">
                  <Badge tone={SEVERITY_TONE[f.severity] ?? 'neutral'}>{f.severity}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-ink">{f.statement}</p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      {t('common.evidence')}: {f.evidence}
                    </p>
                  </div>
                  <Link
                    href={`/agents/${f.owner_agent}`}
                    className="shrink-0 text-xs font-medium text-accent"
                  >
                    {f.owner_agent}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing is flagged right now.</Empty>
          )}
        </Card>

        {/* position */}
        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink">Competitive position</h2>
            <div className="mt-3 space-y-4">
              <ScoreMeter
                value={a?.competitive.us_total ?? null}
                label="Elegant Baby"
                coverage={a?.competitive.us_coverage ?? null}
              />
              {a?.competitive.leader ? (
                <ScoreMeter
                  value={a.competitive.leader_total}
                  label={`Leader: ${a.competitive.leader}`}
                />
              ) : null}
              <p className="text-xs text-ink-3">
                Scored across 13 weighted dimensions. Observations with no evidence, or older
                than their freshness window, are excluded from the total.
              </p>
              <Link href="/competitors" className="inline-block text-xs font-medium text-accent">
                {t('nav.competitors')} →
              </Link>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink">{t('nav.finance')}</h2>
            <dl className="mt-2">
              <KeyValue label="Today">
                {formatMoney(a?.budget.daily_spent ?? 0)} / {formatMoney(a?.budget.daily_limit ?? 0)}
              </KeyValue>
              <KeyValue label="This month">
                {formatMoney(a?.budget.monthly_spent ?? 0)} /{' '}
                {formatMoney(a?.budget.monthly_limit ?? 0)}
              </KeyValue>
              <KeyValue label="Paid workflows">
                {a?.budget.daily_paused || a?.budget.monthly_paused ? (
                  <Badge tone="critical">Paused on budget</Badge>
                ) : (
                  <Badge tone="good">Running</Badge>
                )}
              </KeyValue>
            </dl>
          </Card>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Objectives"
          subtitle="Progress from the recorded baseline towards the target."
          tableRows={(a?.objectives ?? []).map((o) => ({
            label: o.title,
            values: [
              o.current === null ? null : formatNumber(o.current),
              o.target === null ? null : formatNumber(o.target),
              o.progress_pct === null ? null : `${formatNumber(o.progress_pct)}%`,
            ],
          }))}
        >
          {a?.objectives.length ? (
            <ul className="space-y-3.5">
              {a.objectives.map((o) => (
                <li key={o.id}>
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <span className="text-sm text-ink">{o.title}</span>
                    <StatusPill status={o.status === 'no_data' ? 'unavailable' : o.status} />
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(0, Math.min(100, o.progress_pct ?? 0))}%`,
                        background:
                          o.progress_pct === null
                            ? 'var(--line-strong)'
                            : o.progress_pct >= 60
                              ? 'var(--status-good)'
                              : 'var(--seq-400)',
                      }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-ink-3">
                    {o.current === null
                      ? t('common.unavailable')
                      : `${formatNumber(o.current)}${o.unit ? ` ${o.unit}` : ''}`}
                    {o.target !== null ? ` → ${formatNumber(o.target)}${o.unit ? ` ${o.unit}` : ''}` : ''}
                    {o.progress_pct !== null ? ` · ${formatNumber(o.progress_pct)}% of the way` : ''}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty />
          )}
        </ChartCard>

        <ChartCard
          title="Cash tied up in the wrong stock"
          subtitle="Dead stock by SKU, from stock on hand and 30-day sales."
          formatValue={formatMoney}
          tableRows={(a?.health.inventory.dead_stock ?? []).map((d) => ({
            label: `${d.sku} · ${d.name}`,
            values: [formatMoney(d.cash_tied_qar)],
          }))}
        >
          {a?.health.inventory.dead_stock.length ? (
            <BarChart
              data={a.health.inventory.dead_stock.slice(0, 8).map((d) => ({
                label: locale === 'ar' ? d.name : `${d.sku} · ${d.name}`,
                value: d.cash_tied_qar,
                note: `${d.stock_on_hand} on hand · ${d.units_sold_30d} sold in 30 days`,
                tone: 'serious' as const,
              }))}
              formatValue={formatMoney}
            />
          ) : (
            <Empty>No dead stock. Everything on the shelf is moving.</Empty>
          )}
        </ChartCard>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHead title="Open work" />
          <dl className="px-5 py-3">
            <KeyValue label="Open tasks">{a?.open_tasks ?? 0}</KeyValue>
            {Object.entries(a?.open_tasks_by_status ?? {}).map(([k, v]) => (
              <KeyValue key={k} label={k}>
                {v}
              </KeyValue>
            ))}
            <KeyValue label={t('approval.pending')}>
              <Link href="/approvals" className="font-medium text-accent">
                {a?.pending_approvals.length ?? 0}
              </Link>
            </KeyValue>
          </dl>
        </Card>

        <Card>
          <CardHead title="Improvement loop" subtitle={a?.improvement.cycle_note} />
          <dl className="px-5 py-3">
            <KeyValue label="Weaknesses open">{a?.improvement.weaknesses_total ?? 0}</KeyValue>
            <KeyValue label="Experiments">{a?.improvement.experiments_total ?? 0}</KeyValue>
            <KeyValue label="Verified improvements">{a?.improvement.verified_improvements ?? 0}</KeyValue>
            <KeyValue label="Failed attempts">{a?.improvement.failed_attempts ?? 0}</KeyValue>
          </dl>
        </Card>

        <Card>
          <CardHead title="What the system cannot see" subtitle="Named gaps, not guesses." />
          {a?.data_gaps.length ? (
            <ul className="space-y-2 px-5 py-4 text-xs text-ink-2">
              {a.data_gaps.map((g, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-ink-3">·</span>
                  {g}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No gaps reported.</Empty>
          )}
        </Card>
      </div>

      {behind.length ? (
        <div className="mt-5">
          <Note tone="warning">
            {behind.length} objective(s) are behind. The brain re-prioritises these first on its
            next cycle; nothing is actioned without an owner approval where money is involved.
          </Note>
        </div>
      ) : null}
    </>
  );
}
