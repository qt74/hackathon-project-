'use client';

import React, { useState } from 'react';

import { post, put } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { BudgetPosition, MarginPayload } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import { BarChart, ChartCard, LineChart, SegmentedBar, StatTile } from '@/components/charts';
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
  Select,
  Table,
} from '@/components/ui';

interface FinancePayload {
  currency: string;
  budget: BudgetPosition;
  spend: {
    window_days: number;
    total_qar: number;
    estimated_share: number;
    rows: number;
    by_kind: Record<string, number>;
    by_agent: Record<string, number>;
    by_provider: Record<string, number>;
    by_day: Record<string, number>;
    tokens_in: number;
    tokens_out: number;
  };
  margin: MarginPayload;
  pricing_rates: Array<{
    key: string;
    input_qar_per_mtok: number;
    output_qar_per_mtok: number;
    verified: boolean;
    note: string;
  }>;
  pricing_note: string;
}

export default function FinancePage() {
  const { t, formatMoney, formatNumber } = useI18n();
  const fin = useApi<FinancePayload>('/finance', 30_000);
  const [scope, setScope] = useState<'daily' | 'monthly'>('daily');
  const [limit, setLimit] = useState('');

  const setBudget = useAction((body: unknown) => put('/finance/budget', body));
  const resume = useAction(() => post('/finance/budget/resume'));

  if (fin.loading && !fin.data) return <Loading />;
  if (!fin.data) return <ErrorNote error={fin.error} />;

  const f = fin.data;
  const b = f.budget;
  const spendDays = Object.entries(f.spend.by_day).sort(([a], [c]) => a.localeCompare(c));
  const paused = b.daily_paused || b.monthly_paused;
  const spendSeries = [
    { name: 'Spend (QAR)', points: spendDays.map(([d, v]) => ({ x: d.slice(5), y: v })), slot: 0 },
  ];

  return (
    <>
      <PageHead
        title={t('nav.finance')}
        subtitle="What the AI costs to run, against the limits you set. When a limit is reached paid workflows pause themselves; nothing keeps spending in the background."
        right={
          paused ? (
            <Button
              variant="primary"
              loading={resume.pending}
              onClick={async () => {
                await resume.run();
                fin.reload();
              }}
            >
              Resume paid workflows
            </Button>
          ) : null
        }
      />

      <ErrorNote error={fin.error || setBudget.error || resume.error} />

      {paused ? (
        <div className="mb-5">
          <Note tone="critical">
            A budget limit was reached, so paid workflows are paused. Raise the limit or resume them
            explicitly — the system will not restart them on its own.
          </Note>
        </div>
      ) : null}

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Spent today"
          value={b.daily_spent}
          unit="QAR"
          hint={`${formatMoney(b.daily_remaining)} left of ${formatMoney(b.daily_limit)}`}
          higherIsBetter={false}
        />
        <StatTile
          label="Spent this month"
          value={b.monthly_spent}
          unit="QAR"
          hint={`${formatMoney(b.monthly_remaining)} left of ${formatMoney(b.monthly_limit)}`}
          higherIsBetter={false}
        />
        <StatTile
          label={`Spend over ${f.spend.window_days} days`}
          value={f.spend.total_qar}
          unit="QAR"
          hint={`${formatNumber(f.spend.estimated_share * 100, { maximumFractionDigits: 0 })}% of it from unverified rates`}
          higherIsBetter={false}
        />
        <StatTile
          label="Gross margin (30 days)"
          value={f.margin.gross_margin_pct}
          unit="%"
          hint={`${formatMoney(f.margin.gross_profit_30d_qar)} gross profit`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <ChartCard
            title="AI spend by day"
            subtitle={`${f.spend.rows} ledger rows · ${formatNumber(f.spend.tokens_in + f.spend.tokens_out)} tokens`}
            series={spendSeries}
            formatValue={formatMoney}
          >
            {spendDays.length ? (
              <LineChart series={spendSeries} formatValue={formatMoney} />
            ) : (
              <Empty>No spend recorded. The deterministic engine costs nothing to run.</Empty>
            )}
          </ChartCard>

          <div className="grid gap-5 sm:grid-cols-2">
            <Card>
              <CardHead title="By agent" />
              <div className="px-5 py-4">
                {Object.keys(f.spend.by_agent).length ? (
                  <BarChart
                    data={Object.entries(f.spend.by_agent)
                      .sort((a, c) => c[1] - a[1])
                      .slice(0, 8)
                      .map(([label, value]) => ({ label, value }))}
                    formatValue={formatMoney}
                  />
                ) : (
                  <Empty />
                )}
              </div>
            </Card>

            <Card>
              <CardHead title="By kind and provider" />
              <div className="space-y-4 px-5 py-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">By kind</p>
                {Object.keys(f.spend.by_kind).length ? (
                  <SegmentedBar
                    segments={Object.entries(f.spend.by_kind).map(([label, value], i) => ({
                      label,
                      value,
                      slot: i,
                    }))}
                    formatValue={formatMoney}
                  />
                ) : (
                  <p className="text-sm text-ink-3">
                    No paid work has been charged yet, so there is nothing to split by kind.
                  </p>
                )}
                <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-ink-3">
                  By provider
                </p>
                <dl>
                  {Object.entries(f.spend.by_provider).map(([k, v]) => (
                    <KeyValue key={k} label={k}>
                      {formatMoney(v)}
                    </KeyValue>
                  ))}
                </dl>
              </div>
            </Card>
          </div>

          <Card>
            <CardHead title="Provider rates" subtitle={f.pricing_note} />
            <Table head={['Model', 'Input / Mtok', 'Output / Mtok', 'Verified']}>
              {f.pricing_rates.map((r) => (
                <Row key={r.key}>
                  <Cell>{r.key}</Cell>
                  <Cell numeric>{formatMoney(r.input_qar_per_mtok)}</Cell>
                  <Cell numeric>{formatMoney(r.output_qar_per_mtok)}</Cell>
                  <Cell>
                    <Badge tone={r.verified ? 'good' : 'warning'}>
                      {r.verified ? t('common.yes') : t('common.estimate')}
                    </Badge>
                  </Cell>
                </Row>
              ))}
            </Table>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead title="Set a limit" subtitle="Owner only. A hard stop refuses spend outright." />
            <form
              className="space-y-3 px-5 py-4"
              onSubmit={async (e) => {
                e.preventDefault();
                await setBudget.run({ scope, limit_qar: Number(limit), hard_stop: true });
                setLimit('');
                fin.reload();
              }}
            >
              <Field label="Scope">
                <Select
                  className="w-full"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as 'daily' | 'monthly')}
                >
                  <option value="daily">Daily</option>
                  <option value="monthly">Monthly</option>
                </Select>
              </Field>
              <Field label="Limit (QAR)">
                <Input
                  type="number"
                  min={0}
                  step={5}
                  required
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                  placeholder={String(scope === 'daily' ? b.daily_limit : b.monthly_limit)}
                />
              </Field>
              <Button type="submit" variant="primary" loading={setBudget.pending} className="w-full">
                {t('common.save')}
              </Button>
            </form>
            <dl className="border-t border-line px-5 py-3">
              <KeyValue label="Daily hard stop">
                <Badge tone={b.daily_hard_stop ? 'good' : 'warning'}>
                  {b.daily_hard_stop ? 'on' : 'off'}
                </Badge>
              </KeyValue>
              <KeyValue label="Monthly hard stop">
                <Badge tone={b.monthly_hard_stop ? 'good' : 'warning'}>
                  {b.monthly_hard_stop ? 'on' : 'off'}
                </Badge>
              </KeyValue>
              <KeyValue label="Period">
                {b.period_day} · {b.period_month}
              </KeyValue>
            </dl>
          </Card>

          <Card>
            <CardHead title="Trading margin" subtitle={f.margin.method} />
            <dl className="px-5 py-3">
              <KeyValue label="Revenue (30 days)">{formatMoney(f.margin.revenue_30d_qar)}</KeyValue>
              <KeyValue label="Cost of goods">{formatMoney(f.margin.cogs_30d_qar)}</KeyValue>
              <KeyValue label="Gross profit">{formatMoney(f.margin.gross_profit_30d_qar)}</KeyValue>
              <KeyValue label="Top 10 share">
                {f.margin.top10_share_pct === null ? '—' : `${formatNumber(f.margin.top10_share_pct)}%`}
              </KeyValue>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
