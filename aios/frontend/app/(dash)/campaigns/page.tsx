'use client';

import React, { useState } from 'react';

import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Campaign, MetricsPayload } from '@/lib/types';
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
  Field,
  Input,
  Loading,
  Note,
  PageHead,
  Row,
  Select,
  StatusPill,
  Table,
} from '@/components/ui';

export default function CampaignsPage() {
  const { t, formatMoney, formatNumber, formatDate } = useI18n();
  const campaigns = useApi<{ campaigns: Campaign[] }>('/campaigns', 30_000);
  const metrics = useApi<MetricsPayload>('/metrics', 60_000);
  const [form, setForm] = useState({ name: '', channel: 'instagram', objective: '', budget_qar: '0', locale: 'both' });

  const create = useAction((body: unknown) => post('/campaigns', body));

  if (campaigns.loading && !campaigns.data) return <Loading />;
  const rows = campaigns.data?.campaigns ?? [];
  const snap = metrics.data?.snapshot ?? {};

  const byChannel = rows.reduce<Record<string, number>>((acc, c) => {
    acc[c.channel] = (acc[c.channel] ?? 0) + c.budget_qar;
    return acc;
  }, {});

  return (
    <>
      <PageHead
        title={t('nav.campaigns')}
        subtitle="Campaigns are planned here and costed here. Launching ads needs both an owner approval and a connected ad account, so nothing leaves this screen on its own."
      />

      <ErrorNote error={campaigns.error || create.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Social reach"
          value={snap.social_reach?.value ?? null}
          delta={snap.social_reach?.change_pct ?? null}
          deltaLabel="%"
          quality={snap.social_reach?.data_quality}
        />
        <StatTile
          label="Engagement rate"
          value={snap.engagement_rate?.value ?? null}
          unit="%"
          delta={snap.engagement_rate?.change_pct ?? null}
          deltaLabel="%"
          quality={snap.engagement_rate?.data_quality}
        />
        <StatTile
          label="Return on ad spend"
          value={snap.roas?.available ? snap.roas.value : null}
          quality={snap.roas?.data_quality}
          hint="Needs a connected ad account"
        />
        <StatTile
          label="Planned budget"
          value={rows.reduce((a, c) => a + c.budget_qar, 0)}
          unit="QAR"
          hint={`${rows.length} campaign(s)`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead title="Campaigns" right={<Badge tone="neutral">{rows.length}</Badge>} />
          {rows.length ? (
            <Table head={['Campaign', 'Channel', t('common.status'), 'Budget', 'Spent', t('common.created')]}>
              {rows.map((c) => (
                <Row key={c.id}>
                  <Cell>
                    <span className="text-sm font-medium text-ink">{c.name}</span>
                    <span className="block text-xs text-ink-3">{c.objective ?? '—'}</span>
                  </Cell>
                  <Cell>
                    <span className="text-xs uppercase text-ink-2">{c.channel}</span>
                  </Cell>
                  <Cell>
                    <StatusPill status={c.status} />
                  </Cell>
                  <Cell numeric>{formatMoney(c.budget_qar)}</Cell>
                  <Cell numeric>{formatMoney(c.spent_qar)}</Cell>
                  <Cell>
                    <span className="text-xs text-ink-2">{formatDate(c.created_at)}</span>
                  </Cell>
                </Row>
              ))}
            </Table>
          ) : (
            <Empty>No campaigns planned yet.</Empty>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHead title="Plan a campaign" />
            <form
              className="space-y-3 px-5 py-4"
              onSubmit={async (e) => {
                e.preventDefault();
                await create.run({
                  name: form.name,
                  channel: form.channel,
                  objective: form.objective || null,
                  budget_qar: Number(form.budget_qar) || 0,
                  locale: form.locale,
                });
                setForm({ ...form, name: '', objective: '', budget_qar: '0' });
                campaigns.reload();
              }}
            >
              <Field label="Name">
                <Input
                  required
                  minLength={2}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </Field>
              <Field label="Channel">
                <Select
                  className="w-full"
                  value={form.channel}
                  onChange={(e) => setForm({ ...form, channel: e.target.value })}
                >
                  {['instagram', 'tiktok', 'snapchat', 'facebook', 'email', 'whatsapp', 'in_store'].map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Objective">
                <Input
                  value={form.objective}
                  onChange={(e) => setForm({ ...form, objective: e.target.value })}
                  placeholder="e.g. lift repeat purchases before Ramadan"
                />
              </Field>
              <Field label="Budget (QAR)" hint="Planning a budget does not commit it.">
                <Input
                  type="number"
                  min={0}
                  step={10}
                  value={form.budget_qar}
                  onChange={(e) => setForm({ ...form, budget_qar: e.target.value })}
                />
              </Field>
              <Field label="Language">
                <Select
                  className="w-full"
                  value={form.locale}
                  onChange={(e) => setForm({ ...form, locale: e.target.value })}
                >
                  <option value="both">Arabic and English</option>
                  <option value="ar">العربية</option>
                  <option value="en">English</option>
                </Select>
              </Field>
              <Button type="submit" variant="primary" loading={create.pending} className="w-full">
                Save as draft
              </Button>
            </form>
          </Card>

          {Object.keys(byChannel).length ? (
            <Card>
              <CardHead title="Planned budget by channel" />
              <div className="px-5 py-4">
                <SegmentedBar
                  segments={Object.entries(byChannel).map(([label, value], i) => ({ label, value, slot: i }))}
                  formatValue={formatMoney}
                />
              </div>
            </Card>
          ) : null}

          <Note tone="serious">
            Campaign performance stays blank until an ad platform is connected. The system will not
            fill it with a plausible-looking number.
          </Note>
        </div>
      </div>
    </>
  );
}
