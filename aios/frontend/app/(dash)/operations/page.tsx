'use client';

import React from 'react';

import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { OperationsPayload } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import { BarChart, ChartCard, StatTile } from '@/components/charts';
import {
  Badge,
  Button,
  Card,
  CardHead,
  Cell,
  Empty,
  ErrorNote,
  KeyValue,
  Loading,
  Note,
  PageHead,
  QualityTag,
  Row,
  Table,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

export default function OperationsPage() {
  const { t, locale, formatMoney, formatNumber } = useI18n();
  const ops = useApi<OperationsPayload>('/operations', 60_000);
  const task = useAction((title: string, agent: string) =>
    post('/tasks', { title, agent, run_now: true }),
  );

  if (ops.loading && !ops.data) return <Loading />;
  if (!ops.data) return <ErrorNote error={ops.error} />;

  const inv = ops.data.inventory;
  const margin = ops.data.margin;
  const a = inv.assumptions as Record<string, number | string>;

  return (
    <>
      <PageHead
        title={t('nav.operations')}
        subtitle="Stock cover, reorder points and the cash sitting still — each computed from stock on hand and the last 30 days of sales, with the assumptions stated."
        right={
          <Button
            loading={task.pending}
            onClick={async () => {
              await task.run('Review stock cover and propose reorders', 'inventory-manager');
              ops.reload();
            }}
          >
            <Icon name="box" size={15} />
            Ask the inventory manager
          </Button>
        }
      />

      <ErrorNote error={ops.error || task.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="SKUs tracked" value={inv.skus} />
        <StatTile label="In-stock rate" value={inv.in_stock_rate_pct} unit="%" />
        <StatTile label="Stock value" value={inv.total_stock_value_qar} unit="QAR" />
        <StatTile
          label="Cash in dead stock"
          value={inv.dead_stock_value_qar}
          unit="QAR"
          higherIsBetter={false}
          hint={`${inv.dead_stock.length} SKU(s)`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead
            title="Reorder now"
            subtitle={`Flagged when cover will not survive the ${a.lead_time_days}-day lead time plus a ${a.safety_days}-day safety buffer.`}
            right={
              <Badge tone={inv.reorder_now.length ? 'critical' : 'good'}>
                {inv.reorder_now.length} · {formatMoney(inv.reorder_total_cost_qar)}
              </Badge>
            }
          />
          {inv.reorder_now.length ? (
            <Table head={['SKU', 'On hand', 'Velocity/day', 'Cover', 'Order', 'Cost', '']}>
              {inv.reorder_now.map((i) => (
                <Row key={i.sku}>
                  <Cell>
                    <span className="text-sm text-ink">{i.name}</span>
                    <span className="block text-xs text-ink-3">
                      {i.sku} · {i.category}
                    </span>
                  </Cell>
                  <Cell numeric>{i.stock_on_hand}</Cell>
                  <Cell numeric>{formatNumber(i.daily_velocity)}</Cell>
                  <Cell numeric>
                    <span
                      style={{
                        color:
                          (i.cover_days ?? 99) < 7 ? 'var(--status-critical)' : 'var(--ink)',
                      }}
                    >
                      {i.cover_days === null ? '—' : `${formatNumber(i.cover_days)}d`}
                    </span>
                  </Cell>
                  <Cell numeric>{i.suggested_order_units ?? '—'}</Cell>
                  <Cell numeric>{formatMoney(i.suggested_order_cost_qar ?? 0)}</Cell>
                  <Cell>
                    <QualityTag quality={i.data_quality} />
                  </Cell>
                </Row>
              ))}
            </Table>
          ) : (
            <Empty>Nothing needs reordering inside the lead time.</Empty>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHead title="How these numbers were produced" />
            <dl className="px-5 py-3">
              <KeyValue label="Lead time">{a.lead_time_days} days</KeyValue>
              <KeyValue label="Safety buffer">{a.safety_days} days</KeyValue>
              <KeyValue label="Reorder trigger">{a.reorder_trigger_days} days of cover</KeyValue>
              <KeyValue label="Dead stock after">{a.dead_stock_threshold_days} days</KeyValue>
              <KeyValue label="Velocity window">{a.velocity_window_days} days</KeyValue>
            </dl>
            <p className="px-5 pb-4 text-xs leading-relaxed text-ink-3">{a.note}</p>
          </Card>

          <Card>
            <CardHead title="Data quality of this view" />
            <dl className="px-5 py-3">
              {Object.entries(inv.data_quality).map(([k, v]) => (
                <KeyValue key={k} label={k.replace(/_/g, ' ')}>
                  {v} SKU(s)
                </KeyValue>
              ))}
            </dl>
          </Card>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Dead stock"
          subtitle="On the shelf, not selling. The number is the cash tied up."
          formatValue={formatMoney}
          tableRows={inv.dead_stock.map((d) => ({
            label: `${d.sku} · ${d.name}`,
            values: [formatMoney(d.cash_tied_qar), d.units_sold_30d],
          }))}
        >
          {inv.dead_stock.length ? (
            <BarChart
              data={inv.dead_stock.slice(0, 10).map((d) => ({
                label: locale === 'ar' ? d.name : `${d.sku} · ${d.name}`,
                value: d.cash_tied_qar,
                note: `${d.stock_on_hand} on hand · ${d.units_sold_30d} sold in 30 days`,
                tone: 'serious' as const,
              }))}
              formatValue={formatMoney}
            />
          ) : (
            <Empty>No dead stock.</Empty>
          )}
        </ChartCard>

        <Card>
          <CardHead
            title="Margin pressure"
            subtitle="SKUs selling at or near a loss, worth a price or cost conversation."
          />
          {margin.loss_making_skus.length || margin.thin_margin_skus.length ? (
            <Table head={['SKU', 'Price', 'Cost', 'Margin']}>
              {[...margin.loss_making_skus, ...margin.thin_margin_skus].map((m) => (
                <Row key={m.sku}>
                  <Cell>
                    <span className="text-sm text-ink">{m.name}</span>
                    <span className="block text-xs text-ink-3">{m.sku}</span>
                  </Cell>
                  <Cell numeric>{formatMoney(m.price_qar)}</Cell>
                  <Cell numeric>{formatMoney(m.cost_qar)}</Cell>
                  <Cell numeric>
                    <span style={{ color: m.margin_pct < 0 ? 'var(--status-critical)' : 'var(--ink)' }}>
                      {formatNumber(m.margin_pct)}%
                    </span>
                  </Cell>
                </Row>
              ))}
            </Table>
          ) : (
            <Empty>Every SKU carries a healthy margin.</Empty>
          )}
          {margin.skus_missing_cost_or_price.length ? (
            <div className="px-5 pb-4">
              <Note tone="warning">
                {margin.skus_missing_cost_or_price.length} SKU(s) have no cost or no price recorded,
                so they are left out of the margin maths rather than guessed at.
              </Note>
            </div>
          ) : null}
        </Card>
      </div>
    </>
  );
}
