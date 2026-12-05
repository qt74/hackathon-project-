'use client';

import Link from 'next/link';
import React, { useMemo, useState } from 'react';

import { patch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentCard, OrgPayload } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import {
  Badge,
  Button,
  Card,
  Cell,
  ErrorNote,
  Input,
  Loading,
  PageHead,
  Row,
  Select,
  StatusPill,
  Table,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

export default function AgentsPage() {
  const { t, locale, formatMoney, formatNumber, formatDate } = useI18n();
  const org = useApi<OrgPayload>('/org', 20_000);
  const list = useApi<{ agents: AgentCard[]; count: number }>('/agents', 20_000);

  const [q, setQ] = useState('');
  const [dept, setDept] = useState('all');
  const [state, setState] = useState('all');

  const setEnabled = useAction((slug: string, enabled: boolean) =>
    patch(`/agents/${slug}`, { enabled }),
  );
  const setStatus = useAction((slug: string, status: string) => patch(`/agents/${slug}`, { status }));

  const agents = useMemo(() => {
    const all = list.data?.agents ?? [];
    const needle = q.trim().toLowerCase();
    return all.filter((a) => {
      if (dept !== 'all' && a.department_key !== dept) return false;
      if (state === 'enabled' && !a.enabled) return false;
      if (state === 'disabled' && a.enabled) return false;
      if (state !== 'all' && state !== 'enabled' && state !== 'disabled' && a.status !== state) return false;
      if (!needle) return true;
      return (
        a.name.toLowerCase().includes(needle) ||
        a.slug.includes(needle) ||
        a.role_title.toLowerCase().includes(needle) ||
        a.tools.some((tool) => tool.includes(needle))
      );
    });
  }, [dept, list.data, q, state]);

  if (list.loading && !list.data) return <Loading />;

  return (
    <>
      <PageHead
        title={t('nav.agents')}
        subtitle="Every agent, what it may touch, what it has cost and whether it is running. You can pause, resume or disable any of them."
        right={<Badge tone="info">{list.data?.count ?? 0} in this business</Badge>}
      />

      <ErrorNote error={list.error || setEnabled.error || setStatus.error} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <span className="pointer-events-none absolute inset-y-0 start-3 grid place-items-center text-ink-3">
            <Icon name="search" size={15} />
          </span>
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`${t('common.search')}: name, slug or tool`}
            className="ps-9"
          />
        </div>
        <Select value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="all">{t('common.all')} — {t('common.department')}</option>
          {(org.data?.departments ?? []).map((d) => (
            <option key={d.key} value={d.key}>
              {locale === 'ar' ? d.name_ar : d.name} ({d.headcount})
            </option>
          ))}
        </Select>
        <Select value={state} onChange={(e) => setState(e.target.value)}>
          <option value="all">{t('common.all')} — {t('common.status')}</option>
          <option value="enabled">{t('status.idle')} / enabled</option>
          <option value="disabled">{t('status.disabled')}</option>
          <option value="working">{t('status.working')}</option>
          <option value="waiting_approval">{t('status.waiting_approval')}</option>
          <option value="failed">{t('status.failed')}</option>
          <option value="paused">{t('status.paused')}</option>
        </Select>
      </div>

      <Card>
        <Table
          head={[
            t('common.agent'),
            t('common.department'),
            t('common.status'),
            'Runs',
            'Success',
            t('common.cost'),
            'Last run',
            '',
          ]}
        >
          {agents.map((a) => (
            <Row key={a.slug}>
              <Cell>
                <Link href={`/agents/${a.slug}`} className="block">
                  <span className="block whitespace-nowrap text-sm font-medium text-ink">
                    {locale === 'ar' ? a.name_ar : a.name}
                  </span>
                  <span className="block max-w-[240px] truncate text-xs text-ink-3" title={a.role_title}>
                    {a.role_title}
                  </span>
                </Link>
              </Cell>
              <Cell>
                <span className="text-xs uppercase tracking-wide text-ink-2">{a.department_key}</span>
              </Cell>
              <Cell>
                <StatusPill status={a.enabled ? a.status : 'disabled'} />
              </Cell>
              <Cell numeric>{formatNumber(a.runs_total)}</Cell>
              <Cell numeric>
                {a.success_rate_pct === null ? '—' : `${formatNumber(a.success_rate_pct)}%`}
              </Cell>
              <Cell numeric>{formatMoney(a.cost_total_qar)}</Cell>
              <Cell>
                <span className="whitespace-nowrap text-xs text-ink-2">
                  {formatDate(a.last_run_at, true)}
                </span>
              </Cell>
              <Cell>
                <div className="flex justify-end gap-1.5 whitespace-nowrap">
                  {a.status === 'paused' ? (
                    <Button
                      size="sm"
                      title="Resume"
                      onClick={async () => {
                        await setStatus.run(a.slug, 'idle');
                        list.reload();
                      }}
                    >
                      <Icon name="play" size={14} />
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      title="Pause"
                      onClick={async () => {
                        await setStatus.run(a.slug, 'paused');
                        list.reload();
                      }}
                    >
                      <Icon name="pause" size={14} />
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={a.enabled ? 'ghost' : 'primary'}
                    onClick={async () => {
                      await setEnabled.run(a.slug, !a.enabled);
                      list.reload();
                    }}
                  >
                    {a.enabled ? 'Disable' : 'Enable'}
                  </Button>
                </div>
              </Cell>
            </Row>
          ))}
        </Table>
        {!agents.length ? <p className="px-5 py-8 text-sm text-ink-3">{t('common.empty')}</p> : null}
      </Card>
    </>
  );
}
