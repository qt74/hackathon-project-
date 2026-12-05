'use client';

import { useState } from 'react';

import { BarChart } from '@/components/charts';
import {
  Badge, Button, Card, CardHead, Empty, ErrorNote, Field, Input, KeyValue, Loading, Note,
  PageHead, QualityTag, Select, Table,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { del, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentRunResult, MoneyState } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const CATEGORIES = ['groceries', 'bills', 'transport', 'eating-out', 'family', 'health',
  'school', 'business', 'other'];

interface Expense {
  id: string; occurred_on: string; amount_qar: number; category: string;
  note: string | null; method: string | null;
}
interface CommitmentRow {
  id: string; name: string; amount_qar: number; cadence: string; category: string;
  next_due_on: string; auto_pay: boolean; active: boolean; note: string | null;
}

export default function MoneyPage() {
  const { formatMoney, formatNumber } = useI18n();
  const money = useApi<MoneyState>('/me/money');
  const expenses = useApi<{ expenses: Expense[] }>('/me/money/expenses?days=60');
  const commitments = useApi<{ commitments: CommitmentRow[] }>('/me/money/commitments');
  const [exp, setExp] = useState({ amount_qar: '', category: 'groceries', occurred_on: '', note: '' });
  const [com, setCom] = useState({ name: '', amount_qar: '', cadence: 'monthly', category: 'bills', next_due_on: '', auto_pay: false });
  const [comOpen, setComOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const reload = () => { money.reload(); expenses.reload(); commitments.reload(); };

  const addExpense = useAction(async () => {
    await post('/me/money/expenses', {
      amount_qar: Number(exp.amount_qar),
      category: exp.category,
      occurred_on: exp.occurred_on || null,
      note: exp.note.trim() || null,
    });
    setExp({ ...exp, amount_qar: '', note: '' });
    reload();
  });
  const dropExpense = useAction(async (id: string) => { await del(`/me/money/expenses/${id}`); reload(); });
  const addCommitment = useAction(async () => {
    await post('/me/money/commitments', {
      name: com.name.trim(), amount_qar: Number(com.amount_qar), cadence: com.cadence,
      category: com.category, next_due_on: com.next_due_on, auto_pay: com.auto_pay,
    });
    setCom({ ...com, name: '', amount_qar: '', next_due_on: '' });
    setComOpen(false);
    reload();
  });
  const markPaid = useAction(async (id: string) => {
    const res = await post<{ next_due_on: string }>(`/me/money/commitments/${id}/paid`, {});
    setSaid(`Recorded as paid today and moved to ${res.next_due_on}.`);
    reload();
  });
  const dropCommitment = useAction(async (id: string) => { await del(`/me/money/commitments/${id}`); reload(); });
  const askKeeper = useAction(async () => {
    const res = await post<AgentRunResult>('/me/team/money-keeper/run', {});
    setSaid(res.envelope.summary);
  });

  if (money.loading && !money.data) return <Loading />;
  if (!money.data) return <ErrorNote error={money.error} />;
  const m = money.data;

  return (
    <>
      <PageHead
        title="Money"
        subtitle="Everything here is what you entered. The projection is labelled as an estimate and says how it was worked out."
        right={
          <Button variant="primary" loading={askKeeper.pending} onClick={() => askKeeper.run()}>
            <Icon name="coins" size={15} />
            Ask the Money Keeper
          </Button>
        }
      />

      <ErrorNote error={money.error || addExpense.error || addCommitment.error || markPaid.error || dropExpense.error || dropCommitment.error || askKeeper.error} />
      {said ? <Note tone="info">{said}</Note> : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHead title="This month so far" right={<QualityTag quality={m.data_quality} />} />
          <div className="px-5 py-4">
            <p className="text-3xl font-semibold tabular text-ink">{formatMoney(m.month_to_date_qar)}</p>
            <p className="mt-1 text-xs text-ink-3">
              {m.change_vs_last_month_pct === null
                ? 'No comparable point last month yet.'
                : `${m.change_vs_last_month_pct > 0 ? '+' : ''}${m.change_vs_last_month_pct}% against the same point last month (${formatMoney(m.same_point_last_month_qar)}).`}
            </p>
          </div>
          <dl className="border-t border-line px-5 py-3">
            <KeyValue label="Monthly budget">
              {m.budget_qar === null
                ? <span className="text-ink-3">Not set — set it in Settings</span>
                : formatMoney(m.budget_qar)}
            </KeyValue>
            <KeyValue label="Left in budget">
              {m.budget_remaining_qar === null ? '—' : formatMoney(m.budget_remaining_qar)}
            </KeyValue>
            <KeyValue label="Projected month end">
              {formatMoney(m.projected_month_end_qar)}{' '}
              <QualityTag quality={m.projection_data_quality} />
            </KeyValue>
            <KeyValue label="Fixed commitments">{formatMoney(m.commitments_total_monthly_qar)} / month</KeyValue>
          </dl>
          <p className="px-5 pb-4 text-xs text-ink-3">{m.projection_method}</p>
        </Card>

        <Card className="lg:col-span-2">
          <CardHead
            title="Where it went this month"
            subtitle={m.biggest_category ? `Largest: ${m.biggest_category.category} at ${formatMoney(m.biggest_category.amount_qar)}` : 'Nothing recorded this month yet.'}
          />
          <div className="px-3 pb-4 pt-2">
            {m.by_category.length ? (
              <BarChart
                data={m.by_category.map((c) => ({ label: c.category, value: c.amount_qar }))}
                formatValue={(n: number) => formatMoney(n)}
              />
            ) : (
              <p className="px-2 py-10 text-sm text-ink-3">Record an expense below and this fills in.</p>
            )}
          </div>
        </Card>
      </div>

      {m.overdue.length || m.due_soon.length ? (
        <Card className="mt-5">
          <CardHead
            title="Bills to deal with"
            subtitle="Only the ones you marked as paid automatically are recorded for you — the rest wait for you to confirm, because the system cannot know whether you actually paid."
            right={<Badge tone={m.overdue.length ? 'critical' : 'warning'}>
              {formatMoney(m.due_soon_total_qar)}
            </Badge>}
          />
          <ul className="divide-y divide-line">
            {[...m.overdue, ...m.due_soon].map((c) => (
              <li key={c.commitment_id ?? c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">
                    {c.name}{' '}
                    {c.auto_pay ? <Badge tone="info">automatic</Badge> : null}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-3">
                    {formatMoney(c.amount_qar)} · {c.cadence} · due {c.due_on ?? c.next_due_on}
                    {typeof c.days_away === 'number'
                      ? c.days_away < 0 ? ` · ${-c.days_away}d overdue` : ` · in ${c.days_away}d`
                      : ''}
                  </p>
                </div>
                <Button
                  size="sm" variant="quiet"
                  onClick={() => markPaid.run((c.commitment_id ?? c.id)!)}
                >
                  I paid it
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHead title="Record a spend" />
          <form
            className="space-y-4 px-5 py-4"
            onSubmit={(e) => { e.preventDefault(); if (Number(exp.amount_qar) > 0) addExpense.run(); }}
          >
            <Field label="Amount (QAR)">
              <Input type="number" min={0.01} step={0.01} required value={exp.amount_qar}
                     onChange={(e) => setExp({ ...exp, amount_qar: e.target.value })} />
            </Field>
            <Field label="Category">
              <Select value={exp.category} onChange={(e) => setExp({ ...exp, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </Field>
            <Field label="Date (defaults to today)">
              <Input type="date" value={exp.occurred_on}
                     onChange={(e) => setExp({ ...exp, occurred_on: e.target.value })} />
            </Field>
            <Field label="Note (optional)">
              <Input value={exp.note} onChange={(e) => setExp({ ...exp, note: e.target.value })} />
            </Field>
            <Button type="submit" variant="primary" loading={addExpense.pending}>Record it</Button>
          </form>
        </Card>

        <Card className="lg:col-span-2">
          <CardHead
            title="Recurring commitments"
            right={
              <Button size="sm" variant="quiet" onClick={() => setComOpen((v) => !v)}>
                <Icon name="plus" size={14} /> Add
              </Button>
            }
          />
          {comOpen ? (
            <form
              className="grid gap-4 border-b border-line px-5 py-4 md:grid-cols-3"
              onSubmit={(e) => { e.preventDefault(); if (com.name.trim() && com.next_due_on) addCommitment.run(); }}
            >
              <Field label="Name">
                <Input value={com.name} required onChange={(e) => setCom({ ...com, name: e.target.value })} />
              </Field>
              <Field label="Amount (QAR)">
                <Input type="number" min={0.01} step={0.01} required value={com.amount_qar}
                       onChange={(e) => setCom({ ...com, amount_qar: e.target.value })} />
              </Field>
              <Field label="Cadence">
                <Select value={com.cadence} onChange={(e) => setCom({ ...com, cadence: e.target.value })}>
                  {['weekly', 'monthly', 'quarterly', 'yearly'].map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="Next due on">
                <Input type="date" required value={com.next_due_on}
                       onChange={(e) => setCom({ ...com, next_due_on: e.target.value })} />
              </Field>
              <Field label="Category">
                <Select value={com.category} onChange={(e) => setCom({ ...com, category: e.target.value })}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="Paid automatically?" hint="Only these are recorded without asking you.">
                <Select
                  value={com.auto_pay ? 'yes' : 'no'}
                  onChange={(e) => setCom({ ...com, auto_pay: e.target.value === 'yes' })}
                >
                  <option value="no">No — ask me</option>
                  <option value="yes">Yes — direct debit</option>
                </Select>
              </Field>
              <div className="flex items-end gap-2 md:col-span-3">
                <Button type="submit" variant="primary" loading={addCommitment.pending}>Add</Button>
                <Button type="button" variant="quiet" onClick={() => setComOpen(false)}>Cancel</Button>
              </div>
            </form>
          ) : null}
          {commitments.data?.commitments.length ? (
            <Table head={['Commitment', 'Amount', 'Cadence', 'Next due', '']}>
              {commitments.data.commitments.map((c) => (
                <tr key={c.id} className="border-t border-line">
                  <td className="px-4 py-3 text-sm text-ink">
                    {c.name} {c.auto_pay ? <Badge tone="info">automatic</Badge> : null}
                  </td>
                  <td className="px-4 py-3 text-sm tabular text-ink-2">{formatMoney(c.amount_qar)}</td>
                  <td className="px-4 py-3 text-sm text-ink-2">{c.cadence}</td>
                  <td className="px-4 py-3 text-sm text-ink-2">{c.next_due_on}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-end">
                    <Button size="sm" variant="quiet" onClick={() => markPaid.run(c.id)}>I paid it</Button>
                    <Button size="sm" variant="quiet" title="Delete" onClick={() => dropCommitment.run(c.id)}>
                      <Icon name="trash" size={14} />
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty>No commitments recorded. Add rent, school fees or a subscription and bills stop surprising you.</Empty>
          )}
        </Card>
      </div>

      <Card className="mt-5">
        <CardHead
          title="Spending, last 60 days"
          subtitle={`${formatNumber(expenses.data?.expenses.length ?? 0)} entries, all entered by you.`}
        />
        {expenses.data?.expenses.length ? (
          <Table head={['Date', 'Category', 'Amount', 'Note', '']}>
            {expenses.data.expenses.map((e) => (
              <tr key={e.id} className="border-t border-line">
                <td className="px-4 py-2.5 text-sm text-ink-2">{e.occurred_on}</td>
                <td className="px-4 py-2.5 text-sm text-ink-2">{e.category}</td>
                <td className="px-4 py-2.5 text-sm tabular text-ink">{formatMoney(e.amount_qar)}</td>
                <td className="px-4 py-2.5 text-sm text-ink-3">{e.note ?? '—'}</td>
                <td className="px-4 py-2.5 text-end">
                  <Button size="sm" variant="quiet" title="Delete" onClick={() => dropExpense.run(e.id)}>
                    <Icon name="trash" size={14} />
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>Nothing recorded in the last 60 days.</Empty>
        )}
      </Card>

      <Note>{m.note}</Note>
    </>
  );
}
