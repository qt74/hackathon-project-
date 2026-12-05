'use client';

import React, { useState } from 'react';

import { get, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Report } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import {
  Badge,
  Button,
  Card,
  CardHead,
  Empty,
  ErrorNote,
  Loading,
  PageHead,
  Select,
  Tabs,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

export default function ReportsPage() {
  const { t, locale, formatDate } = useI18n();
  const reports = useApi<{ reports: Report[] }>('/reports', 30_000);
  const [kind, setKind] = useState('daily');
  const [open, setOpen] = useState<Report | null>(null);
  const [lang, setLang] = useState<'en' | 'ar'>(locale);

  const generate = useAction((k: string) => post(`/reports/generate?kind=${k}`));
  const load = useAction(async (id: string) => {
    const full = await get<Report>(`/reports/${id}`);
    setOpen(full);
    return full;
  });

  if (reports.loading && !reports.data) return <Loading />;
  const rows = reports.data?.reports ?? [];
  const body = open ? (lang === 'ar' ? open.body_md_ar || open.body_md : open.body_md) : null;

  return (
    <>
      <PageHead
        title={t('nav.reports')}
        subtitle="Executive reports written from the same figures the dashboard shows, in Arabic and English, each one stamped with what produced it."
        right={
          <div className="flex items-center gap-2">
            <Select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </Select>
            <Button
              variant="primary"
              loading={generate.pending}
              onClick={async () => {
                await generate.run(kind);
                reports.reload();
              }}
            >
              <Icon name="file" size={15} />
              Generate
            </Button>
          </div>
        }
      />

      <ErrorNote error={reports.error || generate.error || load.error} />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHead title="Reports" right={<Badge tone="neutral">{rows.length}</Badge>} />
          {rows.length ? (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    className={`w-full px-5 py-3 text-start transition hover:bg-surface-2 ${
                      open?.id === r.id ? 'bg-surface-2' : ''
                    }`}
                    onClick={() => load.run(r.id)}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium text-ink">{r.title}</p>
                      <Badge tone="neutral">{r.kind}</Badge>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-ink-2">{r.summary}</p>
                    <p className="mt-1 text-[11px] text-ink-3">
                      {r.generated_by} · {formatDate(r.created_at, true)}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No reports yet. Generate one, or let the daily workflow write it.</Empty>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHead
            title={open?.title ?? 'Select a report'}
            subtitle={
              open
                ? `${open.kind} · ${formatDate(open.period_start)} → ${formatDate(open.period_end)} · by ${open.generated_by}`
                : undefined
            }
            right={
              open ? (
                <Tabs
                  value={lang}
                  onChange={setLang}
                  options={[
                    { value: 'en', label: 'English' },
                    { value: 'ar', label: 'العربية' },
                  ]}
                />
              ) : null
            }
          />
          {open ? (
            <div dir={lang === 'ar' ? 'rtl' : 'ltr'}>
              <pre className="scrollbar-thin max-h-[36rem] overflow-auto whitespace-pre-wrap px-5 py-4 text-sm leading-relaxed text-ink-2">
                {body || 'This report has no body in that language.'}
              </pre>
            </div>
          ) : (
            <Empty>Pick a report on the left.</Empty>
          )}
        </Card>
      </div>
    </>
  );
}
