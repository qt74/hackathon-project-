'use client';

import React, { useState } from 'react';

import { useI18n } from '@/lib/i18n';
import type { MetricSeries, MetricsPayload } from '@/lib/types';
import { useApi } from '@/lib/useApi';

import { ChartCard, LineChart, StatTile } from '@/components/charts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading, Note, PageHead, QualityTag, Tabs } from '@/components/ui';

const LABELS: Record<string, string> = {
  revenue: 'Revenue',
  gross_margin: 'Gross margin',
  operating_expense: 'Operating expense',
  average_order_value: 'Average order value',
  conversion_rate: 'Conversion rate',
  csat: 'Customer satisfaction',
  repeat_rate: 'Repeat purchase rate',
  website_sessions: 'Website sessions',
  social_reach: 'Social reach',
  engagement_rate: 'Engagement rate',
  roas: 'Return on ad spend',
  in_stock_rate: 'In-stock rate',
  ai_operating_cost: 'AI operating cost',
  competitive_score: 'Competitive score',
};

/** Higher is better for all of these except operating expense and AI cost. */
const LOWER_IS_BETTER = new Set(['operating_expense', 'ai_operating_cost']);

export default function PerformancePage() {
  const { t, formatNumber } = useI18n();
  const metrics = useApi<MetricsPayload>('/metrics', 60_000);
  const [focus, setFocus] = useState('revenue');
  const series = useApi<MetricSeries>(`/metrics/${focus}`);

  if (metrics.loading && !metrics.data) return <Loading />;

  const snap = metrics.data?.snapshot ?? {};
  const available = metrics.data?.available ?? [];
  const unavailable = metrics.data?.unavailable ?? [];

  const points = (series.data?.points ?? []).map((p) => ({
    x: p.period_start.slice(5),
    y: p.value,
  }));

  return (
    <>
      <PageHead
        title={t('nav.performance')}
        subtitle="Fourteen metrics the brain watches. Each one carries its own label: measured, estimated, a target, demonstration data, or not available at all."
        right={<Badge tone="neutral">{t('quality.legend')}</Badge>}
      />

      <ErrorNote error={metrics.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(metrics.data?.core_metrics ?? []).map((key) => {
          const m = snap[key];
          return (
            <StatTile
              key={key}
              label={LABELS[key] ?? key.replace(/_/g, ' ')}
              value={m?.available ? m.value : null}
              unit={m?.unit ?? undefined}
              delta={m?.change_pct ?? null}
              deltaLabel="%"
              quality={m?.data_quality}
              higherIsBetter={!LOWER_IS_BETTER.has(key)}
              hint={m?.available ? undefined : 'No source connected'}
            />
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ChartCard
            title={LABELS[focus] ?? focus}
            subtitle={
              series.data
                ? `${series.data.window_days}-day window · ${series.data.points.length} points`
                : undefined
            }
            series={[{ name: LABELS[focus] ?? focus, points, slot: 0 }]}
            right={
              <Tabs
                value={focus}
                onChange={setFocus}
                options={available.slice(0, 5).map((k) => ({ value: k, label: LABELS[k] ?? k }))}
              />
            }
          >
            {points.length ? (
              <LineChart series={[{ name: LABELS[focus] ?? focus, points, slot: 0 }]} />
            ) : (
              <Empty>No series for this metric.</Empty>
            )}
          </ChartCard>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {available.map((k) => (
              <button
                key={k}
                onClick={() => setFocus(k)}
                className={`rounded-full border px-2.5 py-1 text-xs transition ${
                  focus === k ? 'border-accent text-ink' : 'border-line text-ink-2 hover:text-ink'
                }`}
              >
                {LABELS[k] ?? k}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead title="What the labels mean" />
            <dl className="space-y-2.5 px-5 py-4 text-xs">
              {Object.entries(metrics.data?.legend ?? {}).map(([k, v]) => (
                <div key={k}>
                  <dt className="mb-0.5">
                    <QualityTag quality={k} />
                  </dt>
                  <dd className="text-ink-2">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card>
            <CardHead
              title="Not available"
              subtitle="These need a connected source. The system leaves them blank rather than estimating."
              right={<Badge tone="neutral">{unavailable.length}</Badge>}
            />
            {unavailable.length ? (
              <ul className="space-y-2 px-5 py-4 text-sm text-ink-2">
                {unavailable.map((k) => (
                  <li key={k} className="flex items-center justify-between gap-2">
                    <span>{LABELS[k] ?? k}</span>
                    <QualityTag quality="unavailable" />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Every metric has a source.</Empty>
            )}
          </Card>

          {series.data ? (
            <Note>
              Change is measured by splitting the window in half and comparing the two means, so a
              single spike does not read as a trend. Latest point:{' '}
              {series.data.latest ? formatNumber(series.data.latest.value) : t('common.unavailable')}.
            </Note>
          ) : null}
        </div>
      </div>
    </>
  );
}
