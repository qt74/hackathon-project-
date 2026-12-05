'use client';

import React, { useState } from 'react';

import { ApiError, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { ContentAsset } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import {
  Badge,
  Button,
  Card,
  CardHead,
  Empty,
  ErrorNote,
  Field,
  Input,
  Loading,
  Note,
  PageHead,
  Select,
  StatusPill,
  Textarea,
  cx,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

interface ContentPayload {
  assets: ContentAsset[];
  pipelines: Record<string, string[]>;
  stages: string[];
  paid_stages: string[];
  quotes: Record<string, { cost_qar: number; estimated: boolean; basis: string; units?: number }>;
}

export default function ContentFactoryPage() {
  const { t, formatMoney, formatDate } = useI18n();
  const content = useApi<ContentPayload>('/content', 20_000);
  const [form, setForm] = useState({ kind: 'image', title: '', locale: 'en', idea: '' });
  const [gate, setGate] = useState<string | null>(null);

  const create = useAction((body: unknown) => post('/content', body));
  const advance = useAction((id: string) => post(`/content/${id}/advance`));

  if (content.loading && !content.data) return <Loading />;
  const c = content.data;
  const paid = new Set(c?.paid_stages ?? []);

  return (
    <>
      <PageHead
        title={t('nav.content')}
        subtitle="Research → strategy → script → storyboard → generation → quality → brand → your approval → publishing → performance. The pipeline stops dead at generation and at publishing until you approve."
      />

      <ErrorNote error={content.error || create.error} />
      {advance.error ? <ErrorNote error={advance.error} /> : null}
      {gate ? <Note tone="warning">{gate}</Note> : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHead
              title="Assets in the pipeline"
              subtitle="Each row shows where the asset is and what the next step would cost."
              right={<Badge tone="neutral">{c?.assets.length ?? 0}</Badge>}
            />
            {c?.assets.length ? (
              <ul className="divide-y divide-line">
                {c.assets.map((a) => {
                  const pipeline = c.pipelines[a.kind] ?? c.stages;
                  const atIndex = pipeline.indexOf(a.stage);
                  return (
                    <li key={a.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-ink">{a.title}</p>
                          <p className="text-xs text-ink-3">
                            {a.kind} · {a.locale} · {formatDate(a.updated_at, true)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusPill status={a.status} />
                          {a.cost_estimate_qar ? (
                            <Badge tone="warning">{formatMoney(a.cost_estimate_qar)} next step</Badge>
                          ) : null}
                          <Button
                            size="sm"
                            loading={advance.pending}
                            onClick={async () => {
                              setGate(null);
                              try {
                                await advance.run(a.id);
                                content.reload();
                              } catch (e) {
                                if (e instanceof ApiError && e.needsApproval) {
                                  setGate(e.message);
                                  content.reload();
                                }
                              }
                            }}
                          >
                            Advance
                          </Button>
                        </div>
                      </div>

                      {/* the pipeline, with the paid gates marked */}
                      <ol className="mt-3 flex flex-wrap gap-1">
                        {pipeline.map((stage, i) => (
                          <li
                            key={stage}
                            className={cx(
                              'rounded-full border px-2 py-0.5 text-[11px]',
                              i < atIndex && 'border-transparent bg-surface-2 text-ink-3',
                              i === atIndex && 'border-accent font-medium text-ink',
                              i > atIndex && 'border-line text-ink-3',
                            )}
                            title={paid.has(stage) ? 'This stage costs money and needs your approval' : undefined}
                          >
                            {paid.has(stage) ? '⛔ ' : ''}
                            {stage.replace(/_/g, ' ')}
                          </li>
                        ))}
                      </ol>
                      {a.body ? (
                        <p className="mt-2 line-clamp-3 rounded-xl bg-surface-2 p-3 text-xs text-ink-2">
                          {a.body}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>No assets yet. Brief one on the right.</Empty>
            )}
          </Card>

          <Card>
            <CardHead
              title="What a step costs"
              subtitle="Shown before anything runs. A rate marked as an estimate has not been verified against a provider's price list."
            />
            <ul className="grid gap-2 px-5 py-4 sm:grid-cols-2">
              {Object.entries(c?.quotes ?? {}).map(([kind, q]) => (
                <li
                  key={kind}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2"
                >
                  <span className="text-sm text-ink">{kind}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="tabular text-sm text-ink">{formatMoney(q.cost_qar)}</span>
                    {q.estimated ? <Badge tone="warning">{t('common.estimate')}</Badge> : null}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead title="Brief a new asset" subtitle="Drafting is free. Generation is not." />
            <form
              className="space-y-3 px-5 py-4"
              onSubmit={async (e) => {
                e.preventDefault();
                await create.run({
                  kind: form.kind,
                  title: form.title,
                  locale: form.locale,
                  brief: { idea: form.idea },
                });
                setForm({ ...form, title: '', idea: '' });
                content.reload();
              }}
            >
              <Field label="Kind">
                <Select
                  className="w-full"
                  value={form.kind}
                  onChange={(e) => setForm({ ...form, kind: e.target.value })}
                >
                  {Object.keys(c?.pipelines ?? {}).map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('common.title')}>
                <Input
                  required
                  minLength={2}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </Field>
              <Field label="Language">
                <Select
                  className="w-full"
                  value={form.locale}
                  onChange={(e) => setForm({ ...form, locale: e.target.value })}
                >
                  <option value="en">English</option>
                  <option value="ar">العربية</option>
                  <option value="both">Both</option>
                </Select>
              </Field>
              <Field label="The idea" hint="Real product names and real claims only.">
                <Textarea
                  rows={3}
                  value={form.idea}
                  onChange={(e) => setForm({ ...form, idea: e.target.value })}
                />
              </Field>
              <Button type="submit" variant="primary" loading={create.pending} className="w-full">
                <Icon name="sparkle" size={15} />
                Create the draft
              </Button>
            </form>
          </Card>

          <Note tone="serious">
            Image and video generation need a provider credential. Until one is configured the
            backend refuses the call rather than returning a placeholder asset, so nothing in this
            list is a fake success.
          </Note>
        </div>
      </div>
    </>
  );
}
