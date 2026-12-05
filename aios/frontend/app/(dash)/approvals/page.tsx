'use client';

import React, { useState } from 'react';

import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Approval } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

import { StatTile } from '@/components/charts';
import {
  Badge,
  Button,
  Card,
  CardHead,
  Empty,
  ErrorNote,
  Input,
  KeyValue,
  Loading,
  Note,
  PageHead,
  StatusPill,
  Tabs,
} from '@/components/ui';

interface ApprovalsPayload {
  approvals: Array<Approval & { age_hours: number; task_id: string | null }>;
  pending_count: number;
  pending_cost_qar: number;
  policy: string[];
}

const RISK_TONE: Record<string, 'critical' | 'warning' | 'neutral'> = {
  high: 'critical',
  medium: 'warning',
  low: 'neutral',
};

export default function ApprovalsPage() {
  const { t, formatMoney, formatNumber, formatDate } = useI18n();
  const [view, setView] = useState<'pending' | 'all'>('pending');
  const data = useApi<ApprovalsPayload>(`/approvals?status=${view}`, 15_000);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const decide = useAction((id: string, decision: 'approve' | 'reject', note: string) =>
    post(`/approvals/${id}/${decision}`, { note: note || null }),
  );

  if (data.loading && !data.data) return <Loading />;

  const d = data.data;

  return (
    <>
      <PageHead
        title={t('nav.approvals')}
        subtitle="Nothing irreversible happens without a decision here. Each request states what it will do, what it will cost and whether it can be undone."
        right={
          <Tabs
            value={view}
            onChange={setView}
            options={[
              { value: 'pending', label: t('approval.pending') },
              { value: 'all', label: t('common.all') },
            ]}
          />
        }
      />

      <ErrorNote error={data.error || decide.error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatTile label={t('approval.pending')} value={d?.pending_count ?? 0} />
        <StatTile
          label="Money waiting on you"
          value={d?.pending_cost_qar ?? 0}
          unit="QAR"
          higherIsBetter={false}
        />
        <StatTile
          label="Classes that always need you"
          value={d?.policy.length ?? 0}
          hint="Listed below"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {d?.approvals.length ? (
            d.approvals.map((a) => (
              <Card key={a.id}>
                <CardHead
                  title={a.title}
                  subtitle={a.summary}
                  right={
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={RISK_TONE[a.risk] ?? 'neutral'}>{a.risk} risk</Badge>
                      <Badge tone={a.reversible ? 'neutral' : 'critical'}>
                        {a.reversible ? 'reversible' : 'not reversible'}
                      </Badge>
                      <StatusPill status={a.status} />
                    </div>
                  }
                />
                <dl className="px-5 py-3">
                  <KeyValue label="Kind">{a.kind.replace(/_/g, ' ')}</KeyValue>
                  <KeyValue label="Estimated cost">
                    <span className="font-semibold">{formatMoney(a.estimated_cost_qar)}</span>
                  </KeyValue>
                  <KeyValue label="Requested by">{a.requested_by}</KeyValue>
                  <KeyValue label="Waiting">{formatNumber(a.age_hours)} hours</KeyValue>
                  {a.rationale ? <KeyValue label="Rationale">{a.rationale}</KeyValue> : null}
                  {a.decided_by ? (
                    <>
                      <KeyValue label="Decided by">{a.decided_by}</KeyValue>
                      <KeyValue label="Decided at">{formatDate(a.decided_at, true)}</KeyValue>
                      {a.decision_note ? <KeyValue label="Note">{a.decision_note}</KeyValue> : null}
                    </>
                  ) : null}
                </dl>

                {Object.keys(a.payload ?? {}).length ? (
                  <pre className="scrollbar-thin mx-5 mb-4 max-h-40 overflow-auto rounded-xl bg-surface-2 p-3 text-xs text-ink-2">
                    {JSON.stringify(a.payload, null, 2)}
                  </pre>
                ) : null}

                {a.status === 'pending' ? (
                  <div className="flex flex-wrap items-end gap-2 border-t border-line px-5 py-4">
                    <label className="min-w-[200px] flex-1 text-xs text-ink-2">
                      <span className="mb-1 block">{t('common.note')} (optional)</span>
                      <Input
                        value={notes[a.id] ?? ''}
                        onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })}
                      />
                    </label>
                    <Button
                      variant="primary"
                      loading={decide.pending}
                      onClick={async () => {
                        await decide.run(a.id, 'approve', notes[a.id] ?? '');
                        data.reload();
                      }}
                    >
                      {t('common.approve')} · {formatMoney(a.estimated_cost_qar)}
                    </Button>
                    <Button
                      variant="danger"
                      loading={decide.pending}
                      onClick={async () => {
                        await decide.run(a.id, 'reject', notes[a.id] ?? '');
                        data.reload();
                      }}
                    >
                      {t('common.reject')}
                    </Button>
                  </div>
                ) : null}
              </Card>
            ))
          ) : (
            <Card>
              <Empty>Nothing is waiting on you.</Empty>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead
              title="Always needs your approval"
              subtitle="Enforced in the backend, not merely in this screen."
            />
            <ul className="space-y-1.5 px-5 py-4 text-sm text-ink-2">
              {(d?.policy ?? []).map((p) => (
                <li key={p} className="flex items-center gap-2">
                  <span className="text-ink-3">·</span>
                  {p.replace(/_/g, ' ')}
                </li>
              ))}
            </ul>
          </Card>

          <Note>
            An approval can only be decided once. A tool that needs one is refused with a 402 until
            the matching approval exists and is granted — and refused again if the credential for it
            is missing, rather than returning a pretend result.
          </Note>
        </div>
      </div>
    </>
  );
}
