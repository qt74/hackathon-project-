'use client';

import React, { useState } from 'react';

import { del, get, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { MemoryDoc } from '@/lib/types';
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
  KeyValue,
  Loading,
  Note,
  PageHead,
  QualityTag,
  Row,
  Select,
  Table,
  Textarea,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

interface MemoryPayload {
  documents: MemoryDoc[];
  stats: {
    documents: number;
    chunks: number;
    by_kind: Record<string, number>;
    by_data_quality: Record<string, number>;
    models: string[];
  };
  kinds: string[];
  embeddings: { provider: string; model: string; dimensions: number; semantic: boolean; note: string };
}

interface SearchHit {
  doc_id: string;
  title: string;
  kind: string;
  text: string;
  source: string;
  source_url: string | null;
  confidence: number;
  data_quality: string;
  score: number;
  lexical_score: number;
  vector_score: number;
  updated_at: string | null;
}

export default function MemoryPage() {
  const { t, formatNumber, formatDate } = useI18n();
  const mem = useApi<MemoryPayload>('/memory', 60_000);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [form, setForm] = useState({ kind: 'note', title: '', body: '', locale: 'en', data_quality: 'actual' });

  const search = useAction(async (query: string) => {
    const res = await get<{ results: SearchHit[] }>(`/memory/search?q=${encodeURIComponent(query)}&limit=10`);
    setHits(res.results);
    return res;
  });
  const write = useAction((body: unknown) => post('/memory', body));
  const remove = useAction((id: string) => del(`/memory/${id}`));

  if (mem.loading && !mem.data) return <Loading />;
  const m = mem.data;

  return (
    <>
      <PageHead
        title={t('nav.memory')}
        subtitle="What the company knows, and where each piece came from. Agents retrieve from here before they recommend anything, and every result carries its source, its date and its confidence."
      />

      <ErrorNote error={mem.error || search.error || write.error || remove.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Documents" value={m?.stats.documents ?? 0} />
        <StatTile label="Retrievable chunks" value={m?.stats.chunks ?? 0} />
        <StatTile
          label="Embedding dimensions"
          value={m?.embeddings.dimensions ?? 0}
          hint={m?.embeddings.provider}
        />
        <StatTile
          label="Semantic search"
          value={m?.embeddings.semantic ? 'On' : 'Lexical only'}
          hint={m?.embeddings.semantic ? undefined : 'No embedding provider configured'}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHead
              title="Ask memory a question"
              subtitle="Hybrid retrieval: a keyword score and a vector score, blended. Both are shown so you can see why a result came back."
            />
            <form
              className="flex flex-wrap items-end gap-2 px-5 py-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (q.trim()) await search.run(q.trim());
              }}
            >
              <div className="min-w-[240px] flex-1">
                <Field label={t('common.search')}>
                  <Input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="e.g. what is our returns policy?"
                  />
                </Field>
              </div>
              <Button type="submit" variant="primary" loading={search.pending}>
                <Icon name="search" size={15} />
                {t('common.search')}
              </Button>
            </form>

            {hits ? (
              hits.length ? (
                <ul className="divide-y divide-line border-t border-line">
                  {hits.map((h) => (
                    <li key={h.doc_id + h.text.slice(0, 20)} className="px-5 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-medium text-ink">{h.title}</p>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <QualityTag quality={h.data_quality} />
                          <Badge tone="neutral">{h.kind}</Badge>
                        </div>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-ink-2">{h.text}</p>
                      <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-ink-3">
                        <span>score {formatNumber(h.score)}</span>
                        <span>keyword {formatNumber(h.lexical_score)}</span>
                        <span>vector {formatNumber(h.vector_score)}</span>
                        <span>confidence {formatNumber(h.confidence)}</span>
                        <span>{h.source}</span>
                        {h.source_url ? (
                          <a href={h.source_url} target="_blank" rel="noreferrer" className="text-accent">
                            source
                          </a>
                        ) : null}
                        <span>{formatDate(h.updated_at)}</span>
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Nothing in memory matches that. The system returns nothing rather than the nearest unrelated document.</Empty>
              )
            ) : null}
          </Card>

        </div>

        <div className="space-y-5">
          <Card>
            <CardHead title="Teach it something" />
            <form
              className="space-y-3 px-5 py-4"
              onSubmit={async (e) => {
                e.preventDefault();
                await write.run(form);
                setForm({ ...form, title: '', body: '' });
                mem.reload();
              }}
            >
              <Field label="Kind">
                <Select
                  className="w-full"
                  value={form.kind}
                  onChange={(e) => setForm({ ...form, kind: e.target.value })}
                >
                  {(m?.kinds ?? []).map((k) => (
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
              <Field label="Body">
                <Textarea
                  required
                  rows={5}
                  value={form.body}
                  onChange={(e) => setForm({ ...form, body: e.target.value })}
                />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Language">
                  <Select
                    className="w-full"
                    value={form.locale}
                    onChange={(e) => setForm({ ...form, locale: e.target.value })}
                  >
                    <option value="en">English</option>
                    <option value="ar">العربية</option>
                  </Select>
                </Field>
                <Field label="Data quality">
                  <Select
                    className="w-full"
                    value={form.data_quality}
                    onChange={(e) => setForm({ ...form, data_quality: e.target.value })}
                  >
                    <option value="actual">{t('common.actual')}</option>
                    <option value="estimate">{t('common.estimate')}</option>
                    <option value="target">{t('common.target')}</option>
                  </Select>
                </Field>
              </div>
              <Button type="submit" variant="primary" loading={write.pending} className="w-full">
                {t('common.save')}
              </Button>
            </form>
          </Card>

          <Card>
            <CardHead title="By kind" />
            <div className="px-5 py-4">
              {Object.keys(m?.stats.by_kind ?? {}).length ? (
                <SegmentedBar
                  segments={Object.entries(m!.stats.by_kind).map(([label, value], i) => ({
                    label,
                    value,
                    slot: i,
                  }))}
                />
              ) : (
                <Empty />
              )}
            </div>
            <dl className="border-t border-line px-5 py-3">
              {Object.entries(m?.stats.by_data_quality ?? {}).map(([k, v]) => (
                <KeyValue key={k} label={k.replace(/_/g, ' ')}>
                  {v}
                </KeyValue>
              ))}
            </dl>
          </Card>

          <Note>{m?.embeddings.note}</Note>
          <Note tone="serious">
            Customer names, phone numbers and addresses do not belong in memory. The system stores
            what the work needs and nothing more.
          </Note>
        </div>
      </div>

      <div className="mt-5">
        <Card>
          <CardHead
            title="Everything stored"
            right={<Badge tone="neutral">{m?.documents.length ?? 0}</Badge>}
          />
          <Table head={[t('common.title'), 'Kind', 'Source', 'Quality', 'Access', 'Chunks', 'Updated', '']}>
            {(m?.documents ?? []).map((d) => (
              <Row key={d.id}>
                <Cell>
                  <span className="text-sm text-ink">{d.title}</span>
                  {d.tags.length ? (
                    <span className="block text-xs text-ink-3">{d.tags.join(' · ')}</span>
                  ) : null}
                </Cell>
                <Cell>
                  <Badge tone="neutral">{d.kind}</Badge>
                </Cell>
                <Cell>
                  <span className="text-xs text-ink-2">{d.source}</span>
                </Cell>
                <Cell>
                  <QualityTag quality={d.data_quality} />
                </Cell>
                <Cell>
                  <span className="text-xs text-ink-2">{d.access_level}</span>
                </Cell>
                <Cell numeric>{d.chunks}</Cell>
                <Cell>
                  <span className="text-xs text-ink-2">{formatDate(d.updated_at)}</span>
                </Cell>
                <Cell>
                  <Button
                    size="sm"
                    variant="quiet"
                    title="Delete"
                    onClick={async () => {
                      await remove.run(d.id);
                      mem.reload();
                    }}
                  >
                    <Icon name="x" size={14} />
                  </Button>
                </Cell>
              </Row>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
