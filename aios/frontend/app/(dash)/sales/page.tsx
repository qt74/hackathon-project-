'use client';

import React, { useState } from 'react';

import { useI18n } from '@/lib/i18n';
import type { MetricSeries, MetricsPayload, OperationsPayload, Product } from '@/lib/types';
import { useApi } from '@/lib/useApi';

import { BarChart, ChartCard, LineChart, SegmentedBar, StatTile } from '@/components/charts';
import {
  Badge,
  Card,
  CardHead,
  Cell,
  Empty,
  ErrorNote,
  Loading,
  Note,
  PageHead,
  QualityTag,
  Row,
  Table,
  Tabs,
} from '@/components/ui';

export default function SalesPage() {
  const { t, locale, formatMoney, formatNumber } = useI18n();
  const metrics = useApi<MetricsPayload>('/metrics', 60_000);
  const ops = useApi<OperationsPayload>('/operations', 60_000);
  const products = useApi<{ products: Product[]; count: number }>('/products');
  const [focus, setFocus] = useState<'revenue' | 'average_order_value' | 'conversion_rate' | 'repeat_rate'>('revenue');
  const series = useApi<MetricSeries>(`/metrics/${focus}`);

  if (metrics.loading && !metrics.data) return <Loading />;

  const snap = metrics.data?.snapshot ?? {};
  const margin = ops.data?.margin;
  const rows = products.data?.products ?? [];

  const byCategory = rows.reduce<Record<string, number>>((acc, p) => {
    const key = p.category ?? 'Uncategorised';
    acc[key] = (acc[key] ?? 0) + p.units_sold_30d * p.price_qar;
    return acc;
  }, {});

  const points = (series.data?.points ?? []).map((p) => ({ x: p.period_start.slice(5), y: p.value }));

  return (
    <>
      <PageHead
        title={t('nav.sales')}
        subtitle="Demand, basket size and loyalty, computed from the sales and catalogue tables. Named customers are deliberately not stored here."
      />

      <ErrorNote error={metrics.error || ops.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Revenue (latest period)"
          value={snap.revenue?.value ?? null}
          unit={snap.revenue?.unit ?? undefined}
          delta={snap.revenue?.change_pct ?? null}
          deltaLabel="%"
          quality={snap.revenue?.data_quality}
        />
        <StatTile
          label="Average order value"
          value={snap.average_order_value?.value ?? null}
          unit="QAR"
          delta={snap.average_order_value?.change_pct ?? null}
          deltaLabel="%"
          quality={snap.average_order_value?.data_quality}
        />
        <StatTile
          label="Conversion rate"
          value={snap.conversion_rate?.value ?? null}
          unit="%"
          delta={snap.conversion_rate?.change_pct ?? null}
          deltaLabel="%"
          quality={snap.conversion_rate?.data_quality}
        />
        <StatTile
          label="Repeat purchase rate"
          value={snap.repeat_rate?.value ?? null}
          unit="%"
          delta={snap.repeat_rate?.change_pct ?? null}
          deltaLabel="%"
          quality={snap.repeat_rate?.data_quality}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ChartCard
            title="Demand over time"
            series={[{ name: focus.replace(/_/g, ' '), points, slot: 0 }]}
            right={
              <Tabs
                value={focus}
                onChange={setFocus}
                options={[
                  { value: 'revenue', label: 'Revenue' },
                  { value: 'average_order_value', label: 'AOV' },
                  { value: 'conversion_rate', label: 'Conversion' },
                  { value: 'repeat_rate', label: 'Repeat' },
                ]}
              />
            }
          >
            {points.length ? (
              <LineChart series={[{ name: focus.replace(/_/g, ' '), points, slot: 0 }]} />
            ) : (
              <Empty />
            )}
          </ChartCard>
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink">Customer satisfaction</h2>
            <p className="mt-2 text-2xl font-semibold text-ink">
              {snap.csat?.value === null || snap.csat?.value === undefined
                ? t('common.unavailable')
                : `${formatNumber(snap.csat.value)} / 5`}
            </p>
            <div className="mt-1">
              <QualityTag quality={snap.csat?.data_quality} />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-ink-2">
              Satisfaction is tracked as a score only. Individual reviews, names and contact details
              are not kept in this system: nothing is stored that the work does not need.
            </p>
          </Card>

          {Object.keys(byCategory).length ? (
            <Card>
              <CardHead title="30-day sales by category" subtitle="units sold × price" />
              <div className="px-5 py-4">
                <SegmentedBar
                  segments={Object.entries(byCategory)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6)
                    .map(([label, value], i) => ({ label, value, slot: i }))}
                  formatValue={formatMoney}
                />
              </div>
            </Card>
          ) : null}
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="What actually makes the money"
          subtitle={margin?.method}
          formatValue={formatMoney}
          tableRows={(margin?.top_contributors ?? []).map((m) => ({
            label: `${m.sku} · ${m.name}`,
            values: [formatMoney(m.contribution_30d_qar), `${formatNumber(m.margin_pct)}%`],
          }))}
        >
          {margin?.top_contributors.length ? (
            <BarChart
              data={margin.top_contributors.slice(0, 8).map((m) => ({
                label: locale === 'ar' ? m.name : `${m.sku} · ${m.name}`,
                value: m.contribution_30d_qar,
                note: `${m.units_30d} units · ${formatNumber(m.margin_pct)}% margin`,
              }))}
              formatValue={formatMoney}
            />
          ) : (
            <Empty />
          )}
        </ChartCard>

        <Card>
          <CardHead
            title="Catalogue"
            subtitle="Price, cost and movement per SKU."
            right={<Badge tone="neutral">{products.data?.count ?? 0}</Badge>}
          />
          <Table head={['SKU', 'Price', 'Margin', 'On hand', '30-day units', '']}>
            {rows.slice(0, 40).map((p) => (
              <Row key={p.id}>
                <Cell>
                  <span className="text-sm text-ink">{locale === 'ar' && p.name_ar ? p.name_ar : p.name}</span>
                  <span className="block text-xs text-ink-3">{p.sku}</span>
                </Cell>
                <Cell numeric>{formatMoney(p.price_qar)}</Cell>
                <Cell numeric>{p.margin_pct === null ? '—' : `${formatNumber(p.margin_pct)}%`}</Cell>
                <Cell numeric>{p.stock_on_hand}</Cell>
                <Cell numeric>{p.units_sold_30d}</Cell>
                <Cell>
                  <QualityTag quality={p.data_quality} />
                </Cell>
              </Row>
            ))}
          </Table>
        </Card>
      </div>

      <div className="mt-5">
        <Note>
          Customer-level data is out of scope by design: the system stores aggregate metrics, not
          personal records, so a leak here cannot expose a customer.
        </Note>
      </div>
    </>
  );
}
