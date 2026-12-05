'use client';

import React, { useState } from 'react';

import { getUser, post } from '@/lib/api';
import { useI18n, type Locale } from '@/lib/i18n';
import { useTheme, type Theme } from '@/lib/theme';
import type { SecurityScan, SystemStatus } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import { StatTile } from '@/components/charts';
import {
  Badge,
  Button,
  Card,
  CardHead,
  Empty,
  ErrorNote,
  KeyValue,
  Loading,
  Note,
  PageHead,
  Tabs,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

interface Business {
  slug: string;
  name: string;
  name_ar: string | null;
  industry: string | null;
  market: string | null;
  currency: string;
  locales: string[];
  timezone: string | null;
  brand: Record<string, unknown>;
  profile: Record<string, unknown>;
}

const SEVERITY_TONE: Record<string, 'critical' | 'warning' | 'neutral'> = {
  critical: 'critical',
  high: 'critical',
  medium: 'warning',
  low: 'neutral',
};

export default function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const status = useApi<SystemStatus>('/system/status', 30_000);
  const scan = useApi<SecurityScan>('/system/security-scan', 60_000);
  const business = useApi<Business>('/business');
  const [confirmStop, setConfirmStop] = useState(false);
  const user = getUser();

  const stop = useAction((engage: boolean) =>
    post(`/system/emergency-stop?engage=${engage ? 'true' : 'false'}`),
  );
  const resync = useAction(() => post('/system/resync'));

  if (status.loading && !status.data) return <Loading />;
  const s = status.data;

  return (
    <>
      <PageHead
        title={t('nav.settings')}
        subtitle="How this system is configured, what it cannot do yet, and the switch that stops everything."
        right={
          <Button
            loading={resync.pending}
            onClick={async () => {
              await resync.run();
              status.reload();
            }}
          >
            <Icon name="refresh" size={15} />
            Re-sync from the catalogue
          </Button>
        }
      />

      <ErrorNote error={status.error || stop.error || resync.error} />

      {s?.config_problems.length ? (
        <div className="mb-5">
          <Note tone="critical">
            Configuration problems: {s.config_problems.join(' · ')}
          </Note>
        </div>
      ) : null}

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Agents in the catalogue" value={s?.agents_in_catalogue ?? 0} />
        <StatTile label="Tools registered" value={s?.tools_registered ?? 0} />
        <StatTile
          label="AI providers configured"
          value={s?.configured_providers.length ?? 0}
          hint={s?.configured_providers.join(', ') || 'deterministic engine only'}
        />
        <StatTile
          label="Security findings"
          value={scan.data ? scan.data.findings.length : null}
          higherIsBetter={false}
          hint={scan.data?.passed ? 'No high-severity findings' : 'See the scan below'}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHead title="Runtime" subtitle={s?.honesty_note} />
            <dl className="px-5 py-3">
              <KeyValue label="Application">{s?.app}</KeyValue>
              <KeyValue label="Environment">{s?.env}</KeyValue>
              <KeyValue label="Currency">{s?.currency}</KeyValue>
              <KeyValue label="Database">
                <Badge tone={s?.database.ok ? 'good' : 'critical'}>
                  {s?.database.ok ? 'connected' : 'unreachable'}
                </Badge>
              </KeyValue>
              <KeyValue label="pgvector">
                <Badge tone={s?.pgvector ? 'good' : 'neutral'}>
                  {s?.pgvector ? 'available' : 'not installed — exact cosine in Python instead'}
                </Badge>
              </KeyValue>
              <KeyValue label="Embeddings">
                {s?.embeddings.provider} · {s?.embeddings.dimensions} dimensions ·{' '}
                {s?.embeddings.semantic ? 'semantic' : 'feature-hashed fallback'}
              </KeyValue>
              <KeyValue label="Scheduler">
                <Badge tone={s?.scheduler_enabled ? 'good' : 'neutral'}>
                  {s?.scheduler_enabled ? 'on' : 'off'}
                </Badge>
              </KeyValue>
            </dl>
          </Card>

          <Card>
            <CardHead title="AI providers" />
            <ul className="divide-y divide-line">
              {(s?.providers ?? []).map((p) => (
                <li key={p.provider} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <p className="text-sm text-ink">{p.provider}</p>
                    {p.is_offline_fallback ? (
                      <p className="text-xs text-ink-3">
                        Deterministic fallback: it computes, it does not write prose, and it says so.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {p.selected ? <Badge tone="info">selected</Badge> : null}
                    <Badge tone={p.available ? 'good' : 'neutral'}>
                      {p.available ? 'available' : 'no key'}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHead
              title="Security scan"
              subtitle={
                scan.data
                  ? `${scan.data.checks_run.length} checks · ${scan.data.environment} · ${scan.data.passed ? 'passed' : 'findings to address'}`
                  : undefined
              }
              right={
                scan.data ? (
                  <Badge tone={scan.data.passed ? 'good' : 'critical'}>
                    {scan.data.passed ? 'pass' : 'action needed'}
                  </Badge>
                ) : null
              }
            />
            {scan.data?.findings.length ? (
              <ul className="divide-y divide-line">
                {scan.data.findings.map((f, i) => (
                  <li key={i} className="px-5 py-3">
                    <div className="flex items-start gap-2">
                      <Badge tone={SEVERITY_TONE[f.severity] ?? 'neutral'}>{f.severity}</Badge>
                      <div className="min-w-0">
                        <p className="text-sm text-ink">{f.statement}</p>
                        <p className="mt-0.5 text-xs text-ink-2">Fix: {f.fix}</p>
                        {f.evidence ? (
                          <p className="mt-0.5 text-xs text-ink-3">{f.evidence}</p>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>No findings.</Empty>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead title="This dashboard" />
            <div className="space-y-4 px-5 py-4">
              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-2">Appearance</p>
                <Tabs
                  value={theme}
                  onChange={(v: Theme) => setTheme(v)}
                  options={[
                    { value: 'light', label: t('theme.light') },
                    { value: 'dark', label: t('theme.dark') },
                    { value: 'system', label: t('theme.system') },
                  ]}
                />
              </div>
              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-2">Language</p>
                <Tabs
                  value={locale}
                  onChange={(v: Locale) => setLocale(v)}
                  options={[
                    { value: 'en', label: 'English' },
                    { value: 'ar', label: 'العربية' },
                  ]}
                />
              </div>
              <dl>
                <KeyValue label="Signed in as">{user?.email ?? '—'}</KeyValue>
                <KeyValue label="Role">{user?.role ?? '—'}</KeyValue>
              </dl>
            </div>
          </Card>

          <Card>
            <CardHead title="Business" />
            <dl className="px-5 py-3">
              <KeyValue label="Name">{business.data?.name ?? '—'}</KeyValue>
              <KeyValue label="Arabic name">{business.data?.name_ar ?? '—'}</KeyValue>
              <KeyValue label="Market">{business.data?.market ?? '—'}</KeyValue>
              <KeyValue label="Currency">{business.data?.currency ?? '—'}</KeyValue>
              <KeyValue label="Languages">{(business.data?.locales ?? []).join(', ')}</KeyValue>
              <KeyValue label="Time zone">{business.data?.timezone ?? '—'}</KeyValue>
            </dl>
            <p className="px-5 pb-4 text-xs text-ink-3">
              The system is multi-business by design: a second business gets its own agents, memory
              and budget without a rebuild.
            </p>
          </Card>

          <Card>
            <CardHead
              title="Emergency stop"
              subtitle="Refuses every tool call and every workflow, immediately."
            />
            <div className="px-5 py-4">
              {s?.emergency_stop ? (
                <>
                  <Note tone="critical">
                    Engaged. No agent can act until it is released.
                  </Note>
                  <Button
                    variant="primary"
                    className="mt-3 w-full"
                    loading={stop.pending}
                    onClick={async () => {
                      await stop.run(false);
                      status.reload();
                    }}
                  >
                    Release it
                  </Button>
                </>
              ) : confirmStop ? (
                <div className="space-y-2">
                  <Note tone="warning">
                    This stops all agent activity at once. Running work fails rather than finishing.
                  </Note>
                  <div className="flex gap-2">
                    <Button
                      variant="danger"
                      className="flex-1"
                      loading={stop.pending}
                      onClick={async () => {
                        await stop.run(true);
                        setConfirmStop(false);
                        status.reload();
                      }}
                    >
                      Stop everything
                    </Button>
                    <Button className="flex-1" onClick={() => setConfirmStop(false)}>
                      {t('common.cancel')}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="danger" className="w-full" onClick={() => setConfirmStop(true)}>
                  <Icon name="stop" size={15} />
                  Engage the emergency stop
                </Button>
              )}
              <p className="mt-2 text-xs text-ink-3">
                This is a runtime switch, so a restart returns to the configured state. For a stop
                that survives a restart, set EMERGENCY_STOP=true in the environment.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
