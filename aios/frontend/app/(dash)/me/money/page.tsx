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
const CATEGORY_AR: Record<string, string> = {
  groceries: 'بقالة', bills: 'فواتير', transport: 'مواصلات', 'eating-out': 'مطاعم',
  family: 'العائلة', health: 'صحة', school: 'مدرسة', business: 'أعمال', other: 'أخرى',
  food: 'طعام',
};
const CADENCE_AR: Record<string, string> = {
  weekly: 'أسبوعي', monthly: 'شهري', quarterly: 'ربع سنوي', yearly: 'سنوي',
};

interface Expense {
  id: string; occurred_on: string; amount_qar: number; category: string;
  note: string | null; method: string | null;
}
interface CommitmentRow {
  id: string; name: string; amount_qar: number; cadence: string; category: string;
  next_due_on: string; auto_pay: boolean; active: boolean; note: string | null;
}

export default function MoneyPage() {
  const { m, locale, formatMoney, formatNumber } = useI18n();
  const money = useApi<MoneyState>(`/me/money?lang=${locale}`);
  const expenses = useApi<{ expenses: Expense[] }>('/me/money/expenses?days=60');
  const commitments = useApi<{ commitments: CommitmentRow[] }>('/me/money/commitments');
  const [exp, setExp] = useState({ amount_qar: '', category: 'groceries', occurred_on: '', note: '' });
  const [com, setCom] = useState({ name: '', amount_qar: '', cadence: 'monthly', category: 'bills', next_due_on: '', auto_pay: false });
  const [comOpen, setComOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const cat = (c: string) => m(c, CATEGORY_AR[c] ?? c);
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
    setSaid(m(
      `Recorded as paid today and moved to ${res.next_due_on}.`,
      `سُجّلت كمدفوعة اليوم ونُقلت إلى ${res.next_due_on}.`,
    ));
    reload();
  });
  const dropCommitment = useAction(async (id: string) => { await del(`/me/money/commitments/${id}`); reload(); });
  const askKeeper = useAction(async () => {
    const res = await post<AgentRunResult>('/me/team/money-keeper/run', { locale });
    setSaid(res.envelope.summary);
  });

  if (money.loading && !money.data) return <Loading />;
  if (!money.data) return <ErrorNote error={money.error} />;
  const mo = money.data;

  return (
    <>
      <PageHead
        title={m('Money', 'المال')}
        subtitle={m(
          'Everything here is what you entered. The projection is labelled as an estimate and says how it was worked out.',
          'كل ما هنا هو ما أدخلته أنت. التوقّع موسوم بأنه تقدير ويذكر كيف حُسب.',
        )}
        right={
          <Button variant="primary" loading={askKeeper.pending} onClick={() => askKeeper.run()}>
            <Icon name="coins" size={15} />
            {m('Ask the Money Keeper', 'اسأل أمين المال')}
          </Button>
        }
      />

      <ErrorNote error={money.error || addExpense.error || addCommitment.error || markPaid.error || dropExpense.error || dropCommitment.error || askKeeper.error} />
      {said ? <Note tone="info">{said}</Note> : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHead title={m('This month so far', 'هذا الشهر حتى الآن')} right={<QualityTag quality={mo.data_quality} />} />
          <div className="px-5 py-4">
            <p className="text-3xl font-semibold tabular text-ink">{formatMoney(mo.month_to_date_qar)}</p>
            <p className="mt-1 text-xs text-ink-3">
              {mo.change_vs_last_month_pct === null
                ? m('No comparable point last month yet.', 'لا نقطة مقارنة من الشهر الماضي بعد.')
                : m(
                    `${mo.change_vs_last_month_pct > 0 ? '+' : ''}${mo.change_vs_last_month_pct}% against the same point last month (${formatMoney(mo.same_point_last_month_qar)}).`,
                    `${mo.change_vs_last_month_pct > 0 ? '+' : ''}${mo.change_vs_last_month_pct}% مقارنةً بالنقطة نفسها من الشهر الماضي (${formatMoney(mo.same_point_last_month_qar)}).`,
                  )}
            </p>
          </div>
          <dl className="border-t border-line px-5 py-3">
            <KeyValue label={m('Monthly budget', 'الموازنة الشهرية')}>
              {mo.budget_qar === null
                ? <span className="text-ink-3">{m('Not set — set it in Settings', 'غير مضبوطة — اضبطها في الإعدادات')}</span>
                : formatMoney(mo.budget_qar)}
            </KeyValue>
            <KeyValue label={m('Left in budget', 'المتبقي من الموازنة')}>
              {mo.budget_remaining_qar === null ? '—' : formatMoney(mo.budget_remaining_qar)}
            </KeyValue>
            <KeyValue label={m('Projected month end', 'المتوقَّع نهاية الشهر')}>
              {formatMoney(mo.projected_month_end_qar)}{' '}
              <QualityTag quality={mo.projection_data_quality} />
            </KeyValue>
            <KeyValue label={m('Fixed commitments', 'التزامات ثابتة')}>
              {m(`${formatMoney(mo.commitments_total_monthly_qar)} / month`,
                 `${formatMoney(mo.commitments_total_monthly_qar)} / شهرياً`)}
            </KeyValue>
          </dl>
          <p className="px-5 pb-4 text-xs text-ink-3">{mo.projection_method}</p>
        </Card>

        <Card className="lg:col-span-2">
          <CardHead
            title={m('Where it went this month', 'أين ذهب هذا الشهر')}
            subtitle={mo.biggest_category
              ? m(`Largest: ${mo.biggest_category.category} at ${formatMoney(mo.biggest_category.amount_qar)}`,
                  `الأكبر: ${cat(mo.biggest_category.category)} بمبلغ ${formatMoney(mo.biggest_category.amount_qar)}`)
              : m('Nothing recorded this month yet.', 'لا شيء مسجّل هذا الشهر بعد.')}
          />
          <div className="px-3 pb-4 pt-2">
            {mo.by_category.length ? (
              <BarChart
                data={mo.by_category.map((c) => ({ label: cat(c.category), value: c.amount_qar }))}
                formatValue={(n: number) => formatMoney(n)}
              />
            ) : (
              <p className="px-2 py-10 text-sm text-ink-3">
                {m('Record an expense below and this fills in.', 'سجّل مصروفاً بالأسفل وسيمتلئ هذا.')}
              </p>
            )}
          </div>
        </Card>
      </div>

      {mo.overdue.length || mo.due_soon.length ? (
        <Card className="mt-5">
          <CardHead
            title={m('Bills to deal with', 'فواتير تحتاج تصرفاً')}
            subtitle={m(
              'Only the ones you marked as paid automatically are recorded for you — the rest wait for you to confirm, because the system cannot know whether you actually paid.',
              'لا يُسجَّل تلقائياً إلا ما وسمته بالدفع الآلي — والبقية تنتظر تأكيدك، لأن النظام لا يمكنه أن يعرف إن كنت قد دفعت فعلاً.',
            )}
            right={<Badge tone={mo.overdue.length ? 'critical' : 'warning'}>
              {formatMoney(mo.due_soon_total_qar)}
            </Badge>}
          />
          <ul className="divide-y divide-line">
            {[...mo.overdue, ...mo.due_soon].map((c) => (
              <li key={c.commitment_id ?? c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">
                    {c.name}{' '}
                    {c.auto_pay ? <Badge tone="info">{m('automatic', 'آلي')}</Badge> : null}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-3">
                    {formatMoney(c.amount_qar)} · {m(c.cadence, CADENCE_AR[c.cadence] ?? c.cadence)} ·{' '}
                    {m(`due ${c.due_on ?? c.next_due_on}`, `تستحق ${c.due_on ?? c.next_due_on}`)}
                    {typeof c.days_away === 'number'
                      ? c.days_away < 0
                        ? m(` · ${-c.days_away}d overdue`, ` · متأخرة ${-c.days_away} يوماً`)
                        : m(` · in ${c.days_away}d`, ` · بعد ${c.days_away} يوماً`)
                      : ''}
                  </p>
                </div>
                <Button
                  size="sm" variant="quiet"
                  onClick={() => markPaid.run((c.commitment_id ?? c.id)!)}
                >
                  {m('I paid it', 'دفعتها')}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHead title={m('Record a spend', 'سجّل مصروفاً')} />
          <form
            className="space-y-4 px-5 py-4"
            onSubmit={(e) => { e.preventDefault(); if (Number(exp.amount_qar) > 0) addExpense.run(); }}
          >
            <Field label={m('Amount (QAR)', 'المبلغ (ر.ق)')}>
              <Input type="number" min={0.01} step={0.01} required value={exp.amount_qar}
                     onChange={(e) => setExp({ ...exp, amount_qar: e.target.value })} />
            </Field>
            <Field label={m('Category', 'التصنيف')}>
              <Select value={exp.category} onChange={(e) => setExp({ ...exp, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{cat(c)}</option>)}
              </Select>
            </Field>
            <Field label={m('Date (defaults to today)', 'التاريخ (اليوم افتراضياً)')}>
              <Input type="date" value={exp.occurred_on}
                     onChange={(e) => setExp({ ...exp, occurred_on: e.target.value })} />
            </Field>
            <Field label={m('Note (optional)', 'ملاحظة (اختياري)')}>
              <Input value={exp.note} onChange={(e) => setExp({ ...exp, note: e.target.value })} />
            </Field>
            <Button type="submit" variant="primary" loading={addExpense.pending}>
              {m('Record it', 'سجّله')}
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-2">
          <CardHead
            title={m('Recurring commitments', 'الالتزامات المتكررة')}
            right={
              <Button size="sm" variant="quiet" onClick={() => setComOpen((v) => !v)}>
                <Icon name="plus" size={14} /> {m('Add', 'أضف')}
              </Button>
            }
          />
          {comOpen ? (
            <form
              className="grid gap-4 border-b border-line px-5 py-4 md:grid-cols-3"
              onSubmit={(e) => { e.preventDefault(); if (com.name.trim() && com.next_due_on) addCommitment.run(); }}
            >
              <Field label={m('Name', 'الاسم')}>
                <Input value={com.name} required onChange={(e) => setCom({ ...com, name: e.target.value })} />
              </Field>
              <Field label={m('Amount (QAR)', 'المبلغ (ر.ق)')}>
                <Input type="number" min={0.01} step={0.01} required value={com.amount_qar}
                       onChange={(e) => setCom({ ...com, amount_qar: e.target.value })} />
              </Field>
              <Field label={m('Cadence', 'التكرار')}>
                <Select value={com.cadence} onChange={(e) => setCom({ ...com, cadence: e.target.value })}>
                  {['weekly', 'monthly', 'quarterly', 'yearly'].map((c) => (
                    <option key={c} value={c}>{m(c, CADENCE_AR[c])}</option>
                  ))}
                </Select>
              </Field>
              <Field label={m('Next due on', 'الاستحقاق التالي')}>
                <Input type="date" required value={com.next_due_on}
                       onChange={(e) => setCom({ ...com, next_due_on: e.target.value })} />
              </Field>
              <Field label={m('Category', 'التصنيف')}>
                <Select value={com.category} onChange={(e) => setCom({ ...com, category: e.target.value })}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{cat(c)}</option>)}
                </Select>
              </Field>
              <Field
                label={m('Paid automatically?', 'تُدفع آلياً؟')}
                hint={m(
                  'Only these are recorded without asking you.',
                  'هذه وحدها تُسجَّل دون أن يسألك النظام.',
                )}
              >
                <Select
                  value={com.auto_pay ? 'yes' : 'no'}
                  onChange={(e) => setCom({ ...com, auto_pay: e.target.value === 'yes' })}
                >
                  <option value="no">{m('No — ask me', 'لا — اسألني')}</option>
                  <option value="yes">{m('Yes — direct debit', 'نعم — خصم مباشر')}</option>
                </Select>
              </Field>
              <div className="flex items-end gap-2 md:col-span-3">
                <Button type="submit" variant="primary" loading={addCommitment.pending}>
                  {m('Add', 'أضف')}
                </Button>
                <Button type="button" variant="quiet" onClick={() => setComOpen(false)}>
                  {m('Cancel', 'إلغاء')}
                </Button>
              </div>
            </form>
          ) : null}
          {commitments.data?.commitments.length ? (
            <Table head={[
              m('Commitment', 'الالتزام'), m('Amount', 'المبلغ'), m('Cadence', 'التكرار'),
              m('Next due', 'الاستحقاق التالي'), '',
            ]}>
              {commitments.data.commitments.map((c) => (
                <tr key={c.id} className="border-t border-line">
                  <td className="px-4 py-3 text-sm text-ink">
                    {c.name} {c.auto_pay ? <Badge tone="info">{m('automatic', 'آلي')}</Badge> : null}
                  </td>
                  <td className="px-4 py-3 text-sm tabular text-ink-2">{formatMoney(c.amount_qar)}</td>
                  <td className="px-4 py-3 text-sm text-ink-2">{m(c.cadence, CADENCE_AR[c.cadence] ?? c.cadence)}</td>
                  <td className="px-4 py-3 text-sm text-ink-2">{c.next_due_on}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-end">
                    <Button size="sm" variant="quiet" onClick={() => markPaid.run(c.id)}>
                      {m('I paid it', 'دفعتها')}
                    </Button>
                    <Button
                      size="sm" variant="quiet" title={m('Delete', 'حذف')}
                      onClick={() => dropCommitment.run(c.id)}
                    >
                      <Icon name="trash" size={14} />
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty>
              {m(
                'No commitments recorded. Add rent, school fees or a subscription and bills stop surprising you.',
                'لا التزامات مسجّلة. أضف الإيجار أو الرسوم الدراسية أو اشتراكاً، وتتوقف الفواتير عن مفاجأتك.',
              )}
            </Empty>
          )}
        </Card>
      </div>

      <Card className="mt-5">
        <CardHead
          title={m('Spending, last 60 days', 'المصروفات، آخر 60 يوماً')}
          subtitle={m(
            `${formatNumber(expenses.data?.expenses.length ?? 0)} entries, all entered by you.`,
            `${formatNumber(expenses.data?.expenses.length ?? 0)} إدخالاً، كلها بقلمك أنت.`,
          )}
        />
        {expenses.data?.expenses.length ? (
          <Table head={[
            m('Date', 'التاريخ'), m('Category', 'التصنيف'), m('Amount', 'المبلغ'),
            m('Note', 'ملاحظة'), '',
          ]}>
            {expenses.data.expenses.map((e) => (
              <tr key={e.id} className="border-t border-line">
                <td className="px-4 py-2.5 text-sm text-ink-2">{e.occurred_on}</td>
                <td className="px-4 py-2.5 text-sm text-ink-2">{cat(e.category)}</td>
                <td className="px-4 py-2.5 text-sm tabular text-ink">{formatMoney(e.amount_qar)}</td>
                <td className="px-4 py-2.5 text-sm text-ink-3">{e.note ?? '—'}</td>
                <td className="px-4 py-2.5 text-end">
                  <Button
                    size="sm" variant="quiet" title={m('Delete', 'حذف')}
                    onClick={() => dropExpense.run(e.id)}
                  >
                    <Icon name="trash" size={14} />
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>{m('Nothing recorded in the last 60 days.', 'لا شيء مسجّل في آخر 60 يوماً.')}</Empty>
        )}
      </Card>

      <Note>{mo.note}</Note>
    </>
  );
}
