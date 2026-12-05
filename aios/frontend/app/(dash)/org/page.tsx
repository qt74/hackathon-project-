'use client';

import { useRouter } from 'next/navigation';
import React from 'react';

import { useI18n } from '@/lib/i18n';
import type { OrgPayload } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { useLiveEvents } from '@/lib/useLiveEvents';

import { OrgMap, StatusLegend } from '@/components/org/OrgMap';
import { Badge, Card, ErrorNote, Loading, PageHead } from '@/components/ui';

export default function OrgPage() {
  const router = useRouter();
  const { t, locale, formatMoney } = useI18n();
  const org = useApi<OrgPayload>('/org', 20_000);
  const { events, connected } = useLiveEvents(40);

  if (org.loading && !org.data) return <Loading />;
  if (!org.data) return <ErrorNote error={org.error} />;

  const o = org.data;

  return (
    <>
      <PageHead
        title={t('nav.org')}
        subtitle={t('org.subtitle')}
        right={
          <div className="flex items-center gap-2">
            <Badge tone="info">
              {o.totals.agents} {t('common.agents')}
            </Badge>
            <Badge tone={o.totals.working ? 'info' : 'neutral'}>
              {o.totals.working} {t('common.working')}
            </Badge>
            <Badge tone={connected ? 'good' : 'neutral'}>{connected ? 'Live' : 'Polling'}</Badge>
          </div>
        }
      />

      <ErrorNote error={org.error} />

      <OrgMap org={o} events={events} onOpenAgent={(slug) => router.push(`/agents/${slug}`)} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <StatusLegend />
        <p className="text-xs text-ink-3">
          An edge animates only while that part of the organisation is actually working. Nothing
          here is decorative motion.
        </p>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[...o.departments]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((d) => (
            <Card key={d.key} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {locale === 'ar' ? d.name_ar : d.name}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-3">{d.headcount} agents</p>
                </div>
                <Badge tone={d.working ? 'info' : 'neutral'}>{d.working}</Badge>
              </div>
              <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-ink-2">
                {locale === 'ar' ? d.mandate_ar : d.mandate}
              </p>
              <p className="mt-2 text-xs text-ink-3">
                {t('common.cost')}: {formatMoney(d.cost_total_qar)}
              </p>
            </Card>
          ))}
      </div>
    </>
  );
}
