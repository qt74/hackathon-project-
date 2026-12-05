'use client';

import React, { useState } from 'react';

import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Competitor, DimensionScore, EntityScore, Scorecard } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import { BarChart, ChartCard, ScoreMeter } from '@/components/charts';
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
  Textarea,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

const STATUS_TONE: Record<string, 'good' | 'warning' | 'neutral' | 'serious'> = {
  rated: 'good',
  stale: 'warning',
  no_evidence: 'serious',
  no_observation: 'neutral',
  not_rated: 'neutral',
};

export default function CompetitorsPage() {
  const { t, locale, formatNumber, formatDate } = useI18n();
  const card = useApi<Scorecard>('/competitors/scorecard', 60_000);
  const list = useApi<{ competitors: Competitor[]; dimensions: Scorecard['dimensions'] }>('/competitors');
  const [selected, setSelected] = useState<string>('us');
  const [form, setForm] = useState({
    competitor_id: '',
    dimension: 'pricing',
    observation: '',
    rating: '6',
    evidence_url: '',
    evidence_note: '',
  });

  const rescore = useAction(() => post('/competitors/score'));
  const observe = useAction((id: string, body: unknown) =>
    post(`/competitors/${id}/observations`, body),
  );

  if (card.loading && !card.data) return <Loading />;
  if (!card.data) return <ErrorNote error={card.error} />;

  const sc = card.data;
  const entities: Array<EntityScore & { name: string }> = [
    { ...sc.us, name: 'Elegant Baby' },
    ...sc.competitors.map((c) => ({ ...c, name: c.name ?? 'Competitor' })),
  ];
  const current = selected === 'us' ? entities[0] : entities.find((e) => e.competitor_id === selected) ?? entities[0];

  return (
    <>
      <PageHead
        title={t('nav.competitors')}
        subtitle="Thirteen weighted dimensions, scored only from evidenced observations. An observation with no evidence, or one past its freshness window, is excluded from the total and counted openly below."
        right={
          <Button
            variant="primary"
            loading={rescore.pending}
            onClick={async () => {
              await rescore.run();
              card.reload();
              list.reload();
            }}
          >
            <Icon name="refresh" size={15} />
            Rescore
          </Button>
        }
      />

      <ErrorNote error={card.error || rescore.error || observe.error} />

      <Note tone="serious">{sc.note}</Note>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <ChartCard
            title="Where we stand"
            subtitle="Totals are only comparable alongside their coverage: a high score on thin evidence is not a high score."
            tableRows={entities.map((e) => ({
              label: e.name,
              values: [
                e.total === null ? null : formatNumber(e.total),
                e.coverage === null ? null : `${formatNumber(e.coverage, { maximumFractionDigits: 0 })}%`,
                e.reliability,
              ],
            }))}
          >
            <div className="space-y-4">
              {entities.map((e) => (
                <div key={e.competitor_id} className="flex items-center gap-4">
                  <div className="flex-1">
                    <ScoreMeter value={e.total} label={e.name} coverage={e.coverage} />
                  </div>
                  <Badge
                    tone={
                      e.reliability === 'high' ? 'good' : e.reliability === 'medium' ? 'warning' : 'serious'
                    }
                  >
                    {e.reliability} reliability
                  </Badge>
                </div>
              ))}
            </div>
          </ChartCard>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead title="What was left out" subtitle={current.total_basis} />
            <dl className="px-5 py-3">
              <KeyValue label="Observations used">{current.observations_used}</KeyValue>
              {Object.entries(current.observations_excluded).map(([k, v]) => (
                <KeyValue key={k} label={k.replace(/_/g, ' ')}>
                  <span className={v ? 'font-medium text-[var(--status-serious)]' : ''}>{v}</span>
                </KeyValue>
              ))}
              <KeyValue label="Weight covered">{current.covered_weight} / 100</KeyValue>
            </dl>
          </Card>

          <Card>
            <CardHead
              title="Record an observation"
              subtitle="Evidence is mandatory. Without it the scorer ignores the row, so the form refuses it."
            />
            <form
              className="space-y-3 px-5 py-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!form.competitor_id) return;
                await observe.run(form.competitor_id, {
                  dimension: form.dimension,
                  observation: form.observation,
                  rating: Number(form.rating),
                  evidence_url: form.evidence_url || null,
                  evidence_note: form.evidence_note || null,
                  evidence_kind: form.evidence_url ? 'url' : 'owner_input',
                });
                setForm({ ...form, observation: '', evidence_url: '', evidence_note: '' });
                card.reload();
                list.reload();
              }}
            >
              <Field label="Competitor">
                <Select
                  className="w-full"
                  value={form.competitor_id}
                  onChange={(e) => setForm({ ...form, competitor_id: e.target.value })}
                  required
                >
                  <option value="">—</option>
                  {(list.data?.competitors ?? [])
                    .filter((c) => !c.is_self)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Dimension">
                <Select
                  className="w-full"
                  value={form.dimension}
                  onChange={(e) => setForm({ ...form, dimension: e.target.value })}
                >
                  {sc.dimensions.map((d) => (
                    <option key={d.key} value={d.key}>
                      {locale === 'ar' ? d.label_ar : d.label} ({d.weight})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="What you observed">
                <Textarea
                  rows={2}
                  required
                  minLength={3}
                  value={form.observation}
                  onChange={(e) => setForm({ ...form, observation: e.target.value })}
                />
              </Field>
              <Field label="Rating 0–10">
                <Input
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  value={form.rating}
                  onChange={(e) => setForm({ ...form, rating: e.target.value })}
                />
              </Field>
              <Field label="Evidence URL" hint="A URL or a note is required — one of the two.">
                <Input
                  type="url"
                  value={form.evidence_url}
                  onChange={(e) => setForm({ ...form, evidence_url: e.target.value })}
                />
              </Field>
              <Field label="Evidence note">
                <Input
                  value={form.evidence_note}
                  onChange={(e) => setForm({ ...form, evidence_note: e.target.value })}
                  placeholder="e.g. price list photographed in store, 2026-12-01"
                />
              </Field>
              <Button type="submit" variant="primary" loading={observe.pending} className="w-full">
                Record it
              </Button>
            </form>
          </Card>

          <Card>
            <CardHead title="Tracked competitors" />
            {list.data?.competitors.length ? (
              <ul className="divide-y divide-line">
                {list.data.competitors.map((c) => (
                  <li key={c.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-ink">{c.name}</p>
                      {c.is_self ? <Badge tone="info">us</Badge> : <Badge tone="neutral">{c.tier}</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-3">
                      {c.evidenced}/{c.observations} evidenced · {c.dimensions_covered.length}/13 dimensions
                    </p>
                    {c.demonstration_data ? (
                      <Badge tone="serious" className="mt-1">
                        demonstration data — rename and replace
                      </Badge>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty />
            )}
          </Card>
        </div>
      </div>

      <div className="mt-5">
        <Card>
          <CardHead
            title={`Scorecard — ${current.name}`}
            subtitle={`Method ${current.method_version} · computed ${formatDate(current.computed_at, true)}`}
            right={
              <Select value={selected} onChange={(e) => setSelected(e.target.value)}>
                <option value="us">Elegant Baby</option>
                {sc.competitors.map((c) => (
                  <option key={c.competitor_id} value={c.competitor_id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            }
          />
          <Table head={['Dimension', 'Weight', 'Rating', 'Points', t('common.status'), t('common.evidence')]}>
            {sc.dimensions.map((d) => {
              const row: DimensionScore | undefined = current.scorecard[d.key];
              return (
                <Row key={d.key}>
                  <Cell>
                    <span className="text-sm text-ink">{locale === 'ar' ? d.label_ar : d.label}</span>
                    <span className="block max-w-sm text-xs text-ink-3">{d.criteria}</span>
                  </Cell>
                  <Cell numeric>{d.weight}</Cell>
                  <Cell numeric>{row?.rating === null || row?.rating === undefined ? '—' : formatNumber(row.rating)}</Cell>
                  <Cell numeric>{row?.points === null || row?.points === undefined ? '—' : formatNumber(row.points)}</Cell>
                  <Cell>
                    <Badge tone={STATUS_TONE[row?.status ?? 'no_observation'] ?? 'neutral'}>
                      {(row?.status ?? 'no observation').replace(/_/g, ' ')}
                    </Badge>
                  </Cell>
                  <Cell>
                    {row?.evidence?.length ? (
                      <ul className="space-y-1">
                        {row.evidence.slice(0, 2).map((ev, i) => (
                          <li key={i} className="max-w-xs text-xs text-ink-2">
                            {ev.observation}
                            {ev.url ? (
                              <a
                                href={ev.url}
                                target="_blank"
                                rel="noreferrer"
                                className="ms-1 font-medium text-accent"
                              >
                                source
                              </a>
                            ) : null}
                            <span className="block text-ink-3">
                              {ev.kind} · {formatDate(ev.observed_at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-xs text-ink-3">none</span>
                    )}
                  </Cell>
                </Row>
              );
            })}
          </Table>
        </Card>
      </div>

      <div className="mt-5">
        <ChartCard
          title="Dimension weights"
          subtitle="The thirteen dimensions sum to exactly 100, so a total is always on the same scale."
          tableRows={sc.dimensions.map((d) => ({ label: d.label, values: [d.weight] }))}
        >
          <BarChart
            data={sc.dimensions.map((d) => ({
              label: locale === 'ar' ? d.label_ar : d.label,
              value: d.weight,
              note: `fresh for ${d.freshness_days} days`,
            }))}
          />
        </ChartCard>
      </div>
    </>
  );
}
