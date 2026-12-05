'use client';

import React, { useMemo, useState } from 'react';

import { useI18n } from '@/lib/i18n';
import type { AuditEntry } from '@/lib/types';
import { useApi } from '@/lib/useApi';
import { useLiveEvents, type LiveEvent } from '@/lib/useLiveEvents';

import {
  Badge,
  Card,
  CardHead,
  Cell,
  Dot,
  Empty,
  ErrorNote,
  Input,
  Loading,
  Note,
  PageHead,
  Row,
  Table,
  Tabs,
} from '@/components/ui';

const LEVEL: Record<string, { tone: 'info' | 'good' | 'warning' | 'critical'; colour: string }> = {
  info: { tone: 'info', colour: 'var(--series-1)' },
  success: { tone: 'good', colour: 'var(--status-good)' },
  warn: { tone: 'warning', colour: 'var(--status-warning)' },
  warning: { tone: 'warning', colour: 'var(--status-warning)' },
  error: { tone: 'critical', colour: 'var(--status-critical)' },
};

export default function ActivityPage() {
  const { t, formatDate } = useI18n();
  const [view, setView] = useState<'activity' | 'audit'>('activity');
  const [filter, setFilter] = useState('');
  const history = useApi<{ events: LiveEvent[]; subscribers: number }>('/activity?limit=200', 20_000);
  const audit = useApi<{ entries: AuditEntry[] }>('/audit?limit=300', 30_000);
  const { events: live, connected } = useLiveEvents(120);

  const events = useMemo(() => {
    const seen = new Set(live.map((e) => e.id).filter(Boolean) as string[]);
    const merged = [...live, ...(history.data?.events ?? []).filter((e) => !e.id || !seen.has(e.id))];
    const needle = filter.trim().toLowerCase();
    if (!needle) return merged;
    return merged.filter(
      (e) =>
        e.event_type.toLowerCase().includes(needle) ||
        e.message.toLowerCase().includes(needle) ||
        (e.agent_slug ?? '').includes(needle),
    );
  }, [filter, history.data, live]);

  const entries = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const rows = audit.data?.entries ?? [];
    if (!needle) return rows;
    return rows.filter(
      (e) => e.action.toLowerCase().includes(needle) || e.actor_id.toLowerCase().includes(needle),
    );
  }, [audit.data, filter]);

  if (history.loading && !history.data) return <Loading />;

  return (
    <>
      <PageHead
        title={t('nav.activity')}
        subtitle="Two records: what the agents are doing right now, and the immutable audit trail of every decision, approval and change."
        right={
          <div className="flex items-center gap-2">
            <Badge tone={connected ? 'good' : 'neutral'}>
              <Dot color={connected ? 'var(--status-good)' : 'var(--line-strong)'} pulse={connected} />
              {connected ? 'Streaming' : 'Polling'}
            </Badge>
            <Tabs
              value={view}
              onChange={setView}
              options={[
                { value: 'activity', label: 'Activity' },
                { value: 'audit', label: 'Audit' },
              ]}
            />
          </div>
        }
      />

      <ErrorNote error={history.error || audit.error} />

      <div className="mb-4 max-w-sm">
        <Input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={`${t('common.search')}: event type, agent or action`}
        />
      </div>

      {view === 'activity' ? (
        <Card>
          <CardHead
            title="Agent activity"
            subtitle="Real backend events. Nothing is generated to fill the feed."
            right={<Badge tone="neutral">{events.length}</Badge>}
          />
          {events.length ? (
            <ol className="divide-y divide-line">
              {events.map((e, i) => (
                <li key={e.id ?? `${e.event_type}-${i}`} className="flex items-start gap-3 px-5 py-3">
                  <span className="mt-1.5">
                    <Dot color={LEVEL[e.level ?? 'info']?.colour ?? 'var(--series-1)'} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-ink">{e.message}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-ink-3">
                      <span className="font-medium">{e.event_type}</span>
                      {e.agent_slug ? <span>{e.agent_slug}</span> : null}
                      {e.department_key ? <span>{e.department_key}</span> : null}
                      <span>{formatDate(e.created_at ?? (e as { ts?: string }).ts, true)}</span>
                    </p>
                    {e.data && Object.keys(e.data).length ? (
                      <pre className="scrollbar-thin mt-1 max-h-24 overflow-auto rounded-lg bg-surface-2 p-2 text-[11px] text-ink-3">
                        {JSON.stringify(e.data)}
                      </pre>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <Empty>{t('common.none')}</Empty>
          )}
        </Card>
      ) : (
        <Card>
          <CardHead
            title="Audit trail"
            subtitle="Who did what, when, from where — including failed sign-ins and every budget change."
            right={<Badge tone="neutral">{entries.length}</Badge>}
          />
          <Table head={['When', 'Actor', 'Action', 'Entity', 'Before → after', 'IP']}>
            {entries.map((e) => (
              <Row key={e.id}>
                <Cell>
                  <span className="text-xs text-ink-2">{formatDate(e.created_at, true)}</span>
                </Cell>
                <Cell>
                  <span className="text-sm text-ink">{e.actor_id}</span>
                  <span className="block text-xs text-ink-3">{e.actor_type}</span>
                </Cell>
                <Cell>
                  <Badge
                    tone={
                      e.action.includes('failed') || e.action.includes('denied')
                        ? 'critical'
                        : e.action.includes('approved')
                          ? 'good'
                          : 'neutral'
                    }
                  >
                    {e.action}
                  </Badge>
                </Cell>
                <Cell>
                  <span className="text-xs text-ink-2">
                    {e.entity ?? '—'}
                    {e.entity_id ? ` · ${e.entity_id.slice(0, 8)}` : ''}
                  </span>
                </Cell>
                <Cell>
                  {e.before || e.after ? (
                    <span className="block max-w-sm truncate text-xs text-ink-3">
                      {JSON.stringify(e.before)} → {JSON.stringify(e.after)}
                    </span>
                  ) : (
                    '—'
                  )}
                </Cell>
                <Cell>
                  <span className="text-xs text-ink-3">{e.ip ?? '—'}</span>
                </Cell>
              </Row>
            ))}
          </Table>
          {!entries.length ? <Empty /> : null}
        </Card>
      )}

      <div className="mt-5">
        <Note>
          The audit trail is append-only in use: the API offers no edit or delete for it, and the
          dashboard cannot rewrite history.
        </Note>
      </div>
    </>
  );
}
