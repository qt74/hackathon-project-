'use client';

import React from 'react';

import { useI18n } from '@/lib/i18n';
import type { Integration, SystemStatus } from '@/lib/types';
import { useApi } from '@/lib/useApi';

import { StatTile } from '@/components/charts';
import {
  Badge,
  Card,
  CardHead,
  Empty,
  ErrorNote,
  Loading,
  Note,
  PageHead,
  StatusPill,
} from '@/components/ui';

interface IntegrationsPayload {
  integrations: Integration[];
  configured: string[];
  note: string;
}

export default function IntegrationsPage() {
  const { t } = useI18n();
  const data = useApi<IntegrationsPayload>('/integrations', 60_000);
  const status = useApi<SystemStatus>('/system/status', 60_000);

  if (data.loading && !data.data) return <Loading />;
  const d = data.data;

  const byCategory = (d?.integrations ?? []).reduce<Record<string, Integration[]>>((acc, i) => {
    (acc[i.category] ||= []).push(i);
    return acc;
  }, {});

  return (
    <>
      <PageHead
        title={t('nav.integrations')}
        subtitle="What is actually connected, and what is waiting on a credential. A provider with no key is shown as not configured — the system never reports a connection it does not have."
      />

      <ErrorNote error={data.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Integrations declared" value={d?.integrations.length ?? 0} />
        <StatTile
          label="Configured"
          value={d?.configured.length ?? 0}
          hint={d?.configured.join(', ') || 'none yet'}
        />
        <StatTile
          label="Tools needing a credential"
          value={status.data?.tools_needing_credentials.length ?? 0}
          higherIsBetter={false}
        />
        <StatTile
          label="Tools registered"
          value={status.data?.tools_registered ?? 0}
          hint="Each one permission-checked per agent"
        />
      </div>

      <Note tone="serious">{d?.note}</Note>

      <div className="mt-5 space-y-5">
        {Object.entries(byCategory).map(([category, items]) => (
          <Card key={category}>
            <CardHead
              title={category.replace(/_/g, ' ')}
              right={<Badge tone="neutral">{items.length}</Badge>}
            />
            <ul className="divide-y divide-line">
              {items.map((i) => (
                <li key={i.provider} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{i.provider}</p>
                      <p className="mt-0.5 text-xs text-ink-2">
                        {i.capabilities.join(' · ') || '—'}
                      </p>
                      {i.cost_model ? (
                        <p className="mt-0.5 text-xs text-ink-3">Cost: {i.cost_model}</p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <StatusPill status={i.status} />
                      {i.docs_url ? (
                        <a
                          href={i.docs_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-medium text-accent"
                        >
                          docs
                        </a>
                      ) : null}
                    </div>
                  </div>

                  {i.missing_env.length ? (
                    <div className="mt-2 rounded-xl bg-surface-2 p-3">
                      <p className="text-xs font-medium text-ink">
                        Set these environment variables to enable it:
                      </p>
                      <ul className="mt-1 flex flex-wrap gap-1.5">
                        {i.missing_env.map((e) => (
                          <li key={e}>
                            <code className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-ink-2">
                              {e}
                            </code>
                          </li>
                        ))}
                      </ul>
                      {i.blocked_without ? (
                        <p className="mt-1.5 text-xs text-ink-3">
                          Blocked without it: {i.blocked_without}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ))}
        {!Object.keys(byCategory).length ? (
          <Card>
            <Empty />
          </Card>
        ) : null}
      </div>

      {status.data?.tools_needing_credentials.length ? (
        <div className="mt-5">
          <Card>
            <CardHead
              title="Tools that will refuse until a credential exists"
              subtitle="These return a 501 with the name of the missing variable instead of a fabricated result."
            />
            <ul className="flex flex-wrap gap-1.5 px-5 py-4">
              {status.data.tools_needing_credentials.map((tool) => (
                <li key={tool}>
                  <Badge tone="serious">{tool}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : null}
    </>
  );
}
