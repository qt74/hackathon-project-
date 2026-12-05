'use client';

import Link from 'next/link';
import { useState } from 'react';

import {
  Badge, Button, Card, CardHead, Empty, ErrorNote, KeyValue, Loading, Note, PageHead, QualityTag,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentRunResult, PersonalBusiness } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const TONE: Record<string, 'critical' | 'warning' | 'neutral'> = {
  high: 'critical', medium: 'warning', low: 'neutral',
};

export default function MyBusinessPage() {
  const { formatMoney, formatNumber } = useI18n();
  const biz = useApi<PersonalBusiness>('/me/business');
  const [result, setResult] = useState<AgentRunResult | null>(null);

  const askManager = useAction(async () => {
    const res = await post<AgentRunResult>('/me/team/business-manager/run', {});
    setResult(res);
    biz.reload();
  });

  if (biz.loading && !biz.data) return <Loading />;
  if (!biz.data) return <ErrorNote error={biz.error} />;
  const b = biz.data;
  const created = (result?.computed?.tasks_created as PersonalBusiness['tasks_created']) ?? b.tasks_created;

  return (
    <>
      <PageHead
        title="My business"
        subtitle="Elegant Baby, read from the company side of the system. Nothing here changes the business — it only tells you what needs you."
        right={
          <div className="flex gap-2">
            <Link href="/command">
              <Button variant="quiet"><Icon name="brain" size={15} /> The company OS</Button>
            </Link>
            <Button variant="primary" loading={askManager.pending} onClick={() => askManager.run()}>
              <Icon name="cart" size={15} />
              Ask the Business Manager
            </Button>
          </div>
        }
      />

      <ErrorNote error={biz.error || askManager.error} />

      {b.configured === false ? (
        <Note tone="warning">
          No business is set up yet, so there is nothing to read. {b.note ?? ''}
        </Note>
      ) : null}

      {result ? (
        <Card className="mt-5">
          <div className="px-5 py-4">
            <p className="text-[15px] leading-relaxed text-ink">{result.envelope.summary}</p>
            <p className="mt-2 text-xs text-ink-3">
              {result.simulated
                ? 'Composed offline from the company data — every figure is computed.'
                : `Written by ${result.provider} · ${formatMoney(result.cost_qar)}`}
            </p>
          </div>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead
            title="What the business needs from you"
            subtitle="Each flag carries the number it came from. A flag with no evidence is not shown."
            right={<Badge tone={b.flag_count ? 'warning' : 'good'}>{b.flag_count ?? 0}</Badge>}
          />
          {b.flags?.length ? (
            <ul className="divide-y divide-line">
              {b.flags.map((f, i) => (
                <li key={i} className="px-5 py-3">
                  <div className="flex flex-wrap items-start gap-2">
                    <Badge tone={TONE[f.severity] ?? 'neutral'}>{f.severity}</Badge>
                    <Badge tone="info">{f.area}</Badge>
                    <p className="min-w-0 flex-1 text-sm text-ink">{f.statement}</p>
                  </div>
                  <p className="mt-1 text-xs text-ink-3">
                    Evidence: {f.evidence}
                    {f.owner_agent ? ` · owned by ${f.owner_agent}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing is flagged against the business right now.</Empty>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHead title="Against competitors" right={<QualityTag quality={b.data_quality} />} />
            {b.competitive ? (
              <dl className="px-5 py-3">
                <KeyValue label="Your score">
                  {b.competitive.us_total === null ? 'Not scored yet' : formatNumber(b.competitive.us_total)}
                </KeyValue>
                <KeyValue label="Evidence behind it">
                  {b.competitive.us_coverage === null ? '—' : `${Math.round(b.competitive.us_coverage)}%`}
                </KeyValue>
                <KeyValue label="Leader">{b.competitive.leader_name ?? '—'}</KeyValue>
                <KeyValue label="Their score">
                  {b.competitive.leader_total === null ? '—' : formatNumber(b.competitive.leader_total)}
                </KeyValue>
                <KeyValue label="Gap">
                  {b.competitive.gap === null ? '—' : formatNumber(b.competitive.gap)}
                </KeyValue>
              </dl>
            ) : (
              <p className="px-5 py-4 text-sm text-ink-3">No competitive scoring available.</p>
            )}
          </Card>

          <Card>
            <CardHead
              title="Waiting for your approval"
              subtitle="Nothing is spent or published until you say so."
              right={<Badge tone={b.approvals_waiting?.length ? 'warning' : 'good'}>
                {b.approvals_waiting?.length ?? 0}
              </Badge>}
            />
            {b.approvals_waiting?.length ? (
              <ul className="divide-y divide-line">
                {b.approvals_waiting.map((a) => (
                  <li key={a.approval_id} className="px-5 py-3">
                    <p className="text-sm text-ink">{a.title}</p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      {a.kind} · {formatMoney(a.estimated_cost_qar)} · waiting{' '}
                      {Math.round(a.waiting_hours)}h
                    </p>
                  </li>
                ))}
                <li className="px-5 py-3">
                  <Link href="/approvals">
                    <Button size="sm" variant="quiet">Decide on these →</Button>
                  </Link>
                </li>
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-ink-3">Nothing is waiting.</p>
            )}
          </Card>
        </div>
      </div>

      {created?.length ? (
        <Card className="mt-5">
          <CardHead
            title="Put on your list"
            subtitle="These arrive in your inbox, not your plan — you accept them before they take a slot."
          />
          <ul className="divide-y divide-line">
            {created.map((x, i) => (
              <li key={i} className="px-5 py-3">
                <p className="text-sm text-ink">{x.title}</p>
                <p className="mt-0.5 text-xs text-ink-3">{x.severity} · {x.evidence}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Note>
        {b.note ?? 'The bridge from the company system runs one way: it reads the business and can put a task in your inbox. It never writes to the business, spends money or sends anything.'}
      </Note>
    </>
  );
}
