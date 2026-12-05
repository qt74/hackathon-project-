'use client';

import { useState } from 'react';

import {
  Badge, Button, Card, CardHead, Empty, ErrorNote, Input, Loading, Note, PageHead, Table, cx,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { patch, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentRunResult, TeamMember } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const AREA_ICON: Record<string, string> = {
  life: 'clock', study: 'book', business: 'cart', money: 'coins', admin: 'file', health: 'pulse',
};

interface RunRow {
  id: string; agent_slug: string; status: string; simulated: boolean; provider: string;
  summary: string; cost_qar: number; latency_ms: number | null; error: string | null;
  created_at: string;
}

export default function TeamPage() {
  const { locale, formatMoney } = useI18n();
  const team = useApi<{ team: TeamMember[]; count: number }>('/me/team');
  const runs = useApi<{ runs: RunRow[] }>('/me/runs?limit=20');
  const [open, setOpen] = useState<string | null>(null);
  const [ask, setAsk] = useState('');
  const [result, setResult] = useState<AgentRunResult | null>(null);

  const run = useAction(async (slug: string) => {
    const res = await post<AgentRunResult>(`/me/team/${slug}/run`, { request: ask.trim() });
    setResult(res);
    setAsk('');
    team.reload();
    runs.reload();
  });
  const toggle = useAction(async (slug: string, enabled: boolean) => {
    await patch(`/me/team/${slug}`, { enabled });
    team.reload();
  });

  if (team.loading && !team.data) return <Loading />;
  if (!team.data) return <ErrorNote error={team.error} />;

  return (
    <>
      <PageHead
        title="My team"
        subtitle={`${team.data.count} assistants. Each one runs when you ask it to — nothing runs in the background, and none of them can spend money, send a message or change your business.`}
      />

      <ErrorNote error={team.error || run.error || toggle.error} />

      {result ? (
        <Card className="mt-5">
          <CardHead
            title={locale === 'ar' ? result.agent.name_ar : result.agent.name}
            subtitle={
              result.simulated
                ? 'Composed offline from your own rows — no language model was called, so this cost nothing.'
                : `Written by ${result.provider} (${result.model}) · ${formatMoney(result.cost_qar)}${result.cost_estimated ? ' (estimated)' : ''}`
            }
            right={<Button size="sm" variant="quiet" onClick={() => setResult(null)}>Close</Button>}
          />
          <div className="px-5 py-4">
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink">
              {result.envelope.summary}
            </p>
            {result.envelope.data_gaps?.length ? (
              <div className="mt-3 rounded-xl border border-line p-3">
                <p className="text-xs font-medium text-ink">What it could not know</p>
                <ul className="mt-1 space-y-0.5">
                  {result.envelope.data_gaps.map((g, i) => (
                    <li key={i} className="text-xs text-ink-3">· {g}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {result.error ? <Note tone="warning">{result.error}</Note> : null}
          </div>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {team.data.team.map((a) => (
          <Card key={a.slug} className={cx('flex h-full flex-col', !a.enabled && 'opacity-60')}>
            <div className="flex items-start gap-3 px-5 pb-3 pt-4">
              <span
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white"
                style={{ background: 'var(--series-1)' }}
              >
                <Icon name={AREA_ICON[a.area] ?? 'sparkle'} size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">
                  {locale === 'ar' ? a.name_ar : a.name}
                </p>
                <p className="text-xs leading-snug text-ink-3">
                  {locale === 'ar' ? a.role_title_ar : a.role_title}
                </p>
              </div>
              <Badge tone={a.enabled ? (a.status === 'paused' ? 'warning' : 'good') : 'neutral'}>
                {a.enabled ? a.status : 'off'}
              </Badge>
            </div>

            <ul className="space-y-1 px-5 pb-3">
              {a.does.slice(0, 3).map((d, i) => (
                <li key={i} className="text-xs text-ink-2">· {d}</li>
              ))}
            </ul>

            <p className="px-5 pb-3 text-[11px] text-ink-3">
              Runs: {a.runs_when.replace(/\.$/, '')}. A provider key changes{' '}
              {a.needs_provider_for}; without one it still works and says so.
            </p>

            <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
              <Button
                size="sm" variant="primary"
                loading={run.pending}
                disabled={!a.enabled}
                onClick={() => { setOpen(null); run.run(a.slug); }}
              >
                <Icon name="play" size={13} /> Run
              </Button>
              <Button size="sm" variant="quiet" onClick={() => setOpen(open === a.slug ? null : a.slug)}>
                Ask something
              </Button>
              <Button size="sm" variant="quiet" onClick={() => toggle.run(a.slug, !a.enabled)}>
                {a.enabled ? 'Disable' : 'Enable'}
              </Button>
              <span className="ms-auto text-[11px] tabular text-ink-3">
                {a.runs_total} run(s) · {formatMoney(a.cost_total_qar)}
              </span>
            </div>

            {open === a.slug ? (
              <form
                className="flex items-center gap-2 border-t border-line px-5 py-3"
                onSubmit={(e) => { e.preventDefault(); setOpen(null); run.run(a.slug); }}
              >
                <Input
                  value={ask}
                  onChange={(e) => setAsk(e.target.value)}
                  placeholder="What do you want from it?"
                  autoFocus
                />
                <Button type="submit" size="sm" variant="primary" loading={run.pending}>
                  <Icon name="play" size={13} />
                </Button>
              </form>
            ) : null}
          </Card>
        ))}
      </div>

      <Card className="mt-5">
        <CardHead
          title="What they have done"
          subtitle="Every run is recorded with its cost, whether a model was called, and how long it took."
        />
        {runs.data?.runs.length ? (
          <Table head={['When', 'Who', 'What it said', 'Model', 'Cost']}>
            {runs.data.runs.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-3">
                  {new Date(r.created_at).toLocaleString([], {
                    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-sm text-ink-2">{r.agent_slug}</td>
                <td className="px-4 py-2.5 text-sm text-ink">
                  {r.error ? <span className="text-ink-3">{r.error}</span> : r.summary}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-3">
                  {r.simulated ? 'offline engine' : r.provider}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-sm tabular text-ink-2">
                  {formatMoney(r.cost_qar)}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>Nothing has run yet. Press Run on any of them.</Empty>
        )}
      </Card>

      <Note>
        None of these assistants can transfer money, send an email or a message, publish anything,
        change your business, read your secrets or alter their own permissions — those tools are
        refused in code, not by instruction, and there is a test for each one.
      </Note>
    </>
  );
}
