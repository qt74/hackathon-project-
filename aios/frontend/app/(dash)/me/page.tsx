'use client';

import Link from 'next/link';
import { useState } from 'react';

import { Badge, Button, Card, CardHead, ErrorNote, KeyValue, Loading, Note, PageHead } from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { patch, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentRunResult, Brief, DayReview, PlanBlock } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const AREA_COLOUR: Record<string, string> = {
  life: 'var(--series-1)',
  study: 'var(--series-2)',
  business: 'var(--series-3)',
  money: 'var(--series-4)',
  admin: 'var(--series-5)',
  health: 'var(--series-6)',
};

const AREA_AR: Record<string, string> = {
  life: 'الحياة', study: 'الدراسة', business: 'الأعمال',
  money: 'المال', admin: 'المعاملات', health: 'الصحة',
};

const SEVERITY_TONE: Record<string, 'serious' | 'warning' | 'neutral'> = {
  high: 'serious',
  medium: 'warning',
  low: 'neutral',
};

/** Times are shown in the zone the plan was computed in, not the browser's:
 *  a day built for Asia/Qatar must not read as 05:00 because the machine
 *  rendering it happens to sit on UTC. */
function hhmm(iso: string, timeZone: string, tag: string) {
  return new Date(iso).toLocaleTimeString(tag, {
    hour: '2-digit', minute: '2-digit', timeZone,
  });
}

function Block({ b, tz, onDone }: { b: PlanBlock; tz: string; onDone: (id: string) => void }) {
  const { m, tag } = useI18n();
  const colour = AREA_COLOUR[b.area] ?? 'var(--line-strong)';
  return (
    <div className="flex items-start gap-3 py-2.5">
      <div className="w-24 shrink-0 pt-0.5 text-xs tabular text-ink-3">
        {hhmm(b.start, tz, tag)} – {hhmm(b.end, tz, tag)}
      </div>
      <span
        className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
        style={{ background: colour }}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-ink">{b.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
          <span>{b.minutes} {m('min', 'دقيقة')}</span>
          {b.kind === 'commitment' ? <Badge tone="info">{m('fixed', 'موعد ثابت')}</Badge> : null}
          {b.partial ? (
            <Badge tone="warning">
              {m(
                `started only · ${b.remaining_minutes} min left of ${b.estimate_minutes}`,
                `بداية فقط · يتبقى ${b.remaining_minutes} من ${b.estimate_minutes} دقيقة`,
              )}
            </Badge>
          ) : null}
          {b.why?.length ? <span className="text-ink-3">{b.why.slice(0, 2).join(' · ')}</span> : null}
        </p>
      </div>
      {b.task_id ? (
        <Button size="sm" variant="quiet" title={m('Mark done', 'تم')} onClick={() => onDone(b.task_id!)}>
          <Icon name="check" size={14} />
        </Button>
      ) : null}
    </div>
  );
}

export default function TodayPage() {
  const { m, locale, tag, formatMoney, formatNumber } = useI18n();
  const brief = useApi<Brief>(`/me/brief?lang=${locale}`);
  const review = useApi<DayReview>('/me/review');
  const [runResult, setRunResult] = useState<AgentRunResult | null>(null);

  const complete = useAction(async (id: string) => {
    await patch(`/me/tasks/${id}`, { status: 'done' });
    brief.reload();
    review.reload();
  });
  const runChief = useAction(async () => {
    const res = await post<AgentRunResult>('/me/team/chief-of-staff/run', { locale });
    setRunResult(res);
    brief.reload();
    return res;
  });

  if (brief.loading && !brief.data) return <Loading />;
  if (!brief.data) return <ErrorNote error={brief.error} />;

  const d = brief.data;
  const s = d.plan.stats;
  const hours = (mins: number) =>
    m(`${Math.floor(mins / 60)}h ${mins % 60}m`,
      `${Math.floor(mins / 60)} س ${mins % 60} د`);

  return (
    <>
      <PageHead
        title={
          d.greeting_name
            ? m(`Your day, ${d.greeting_name}`, `يومك، ${d.greeting_name}`)
            : m('Your day', 'يومك')
        }
        subtitle={`${new Date(`${d.date}T12:00:00Z`).toLocaleDateString(tag, {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
        })} · ${d.timezone}`}
        right={
          <div className="flex items-center gap-2">
            {d.is_rest_day ? <Badge tone="info">{m('Rest day', 'يوم راحة')}</Badge> : null}
            <Button variant="primary" loading={runChief.pending} onClick={() => runChief.run()}>
              <Icon name="brain" size={15} />
              {m('Ask the Chief of Staff', 'اسأل رئيس المكتب')}
            </Button>
          </div>
        }
      />

      <ErrorNote error={brief.error || complete.error || runChief.error} />

      <Card className="mt-5">
        <div className="px-5 py-4">
          <p className="text-[15px] leading-relaxed text-ink">
            {runResult ? runResult.envelope.summary : d.narrative}
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-3">
            <Icon name="alert" size={13} />
            {(runResult ? runResult.simulated : d.narrative_simulated)
              ? m(
                  'Composed by the offline engine from your own rows — every figure is computed, no language model was called.',
                  'ركّبه المحرك المحلي من بياناتك أنت — كل رقم محسوب، ولم يُستدعَ أي نموذج لغوي.',
                )
              : m(
                  `Written by ${runResult?.provider} · ${formatMoney(runResult?.cost_qar ?? 0)}`,
                  `كتبه ${runResult?.provider} · ${formatMoney(runResult?.cost_qar ?? 0)}`,
                )}
          </p>
        </div>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHead
              title={m("Today's plan", 'خطة اليوم')}
              subtitle={m(
                `${hours(s.planned_minutes)} planned · ${hours(s.free_minutes_left)} still free · computed from your hours, not guessed`,
                `${hours(s.planned_minutes)} مخطّطة · ${hours(s.free_minutes_left)} ما زالت حرة · محسوبة من ساعاتك أنت، لا مُقدَّرة`,
              )}
              right={
                <Link href="/me/plan">
                  <Button size="sm" variant="quiet">{m('The week →', 'الأسبوع ←')}</Button>
                </Link>
              }
            />
            <div className="divide-y divide-line px-5">
              {d.plan.blocks.length ? (
                d.plan.blocks.map((b, i) => (
                  <Block
                    key={`${b.start}-${i}`}
                    b={b}
                    tz={d.timezone}
                    onDone={(id) => complete.run(id)}
                  />
                ))
              ) : (
                <p className="py-8 text-sm text-ink-3">
                  {m(
                    'Nothing is scheduled. Add a task and the plan builds itself.',
                    'لا شيء مجدول. أضف مهمة وتُبنى الخطة من تلقاء نفسها.',
                  )}
                </p>
              )}
            </div>

            {s.overflow_minutes > 0 ? (
              <div className="border-t border-line px-5 py-3">
                <p className="text-sm font-medium text-ink">
                  {m(
                    `${hours(s.overflow_minutes)} will not be finished today`,
                    `${hours(s.overflow_minutes)} لن تُنجز اليوم`,
                  )}
                </p>
                <p className="mt-0.5 text-xs text-ink-3">
                  {m(
                    `${s.tasks_unscheduled} task(s) have no slot at all; ${s.tasks_started_not_finished} are started but not finished (${hours(s.unfinished_minutes)} left). Listed, not dropped.`,
                    `${s.tasks_unscheduled} مهمة بلا وقت أصلاً، و${s.tasks_started_not_finished} تبدأ ولا تنتهي (يتبقى ${hours(s.unfinished_minutes)}). مذكورة لا محذوفة.`,
                  )}
                </p>
                <ul className="mt-2 space-y-1">
                  {d.plan.unscheduled.map((u) => (
                    <li key={u.task_id} className="text-xs text-ink-2">
                      · {u.title} — {u.minutes} {m('min', 'دقيقة')} — {u.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>

          <Card>
            <CardHead
              title={m('Start with these three', 'ابدأ بهذه الثلاث')}
              subtitle={m(
                'Chosen on deadline, priority, whether it is already started, and how long it has waited.',
                'اختيرت بحسب الموعد النهائي والأولوية وهل بدأت فعلاً وكم انتظرت.',
              )}
            />
            <ol className="divide-y divide-line">
              {d.top_three.length ? (
                d.top_three.map((t3, i) => (
                  <li key={t3.task_id} className="flex items-start gap-3 px-5 py-3">
                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-semibold text-ink-2">
                      {formatNumber(i + 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-ink">{t3.title}</p>
                      <p className="mt-0.5 text-xs text-ink-3">
                        {t3.why.join(' · ')} · {t3.estimate_minutes} {m('min', 'دقيقة')}
                      </p>
                    </div>
                    <Button size="sm" variant="quiet" onClick={() => complete.run(t3.task_id)}>
                      <Icon name="check" size={14} />
                    </Button>
                  </li>
                ))
              ) : (
                <li className="px-5 py-6 text-sm text-ink-3">
                  {m('Nothing open. Enjoy it.', 'لا شيء مفتوح. استمتع.')}
                </li>
              )}
            </ol>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHead
              title={m('What needs you', 'ما يحتاجك')}
              subtitle={m(
                'Each one is a fact with a number behind it.',
                'كل بند حقيقة وراءها رقم.',
              )}
              right={<Badge tone={d.needs_attention.length ? 'warning' : 'good'}>
                {formatNumber(d.needs_attention.length)}
              </Badge>}
            />
            {d.needs_attention.length ? (
              <ul className="divide-y divide-line">
                {d.needs_attention.map((a, i) => (
                  <li key={i} className="px-5 py-3">
                    <div className="flex items-start gap-2">
                      <Badge tone={SEVERITY_TONE[a.severity] ?? 'neutral'}>
                        {m(a.area, AREA_AR[a.area] ?? a.area)}
                      </Badge>
                      <p className="flex-1 text-sm text-ink">{a.statement}</p>
                    </div>
                    <p className="mt-1 text-xs text-ink-3">
                      {m('Evidence', 'الدليل')}: {a.evidence}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-ink-3">
                {m('Nothing is overdue or at risk.', 'لا شيء متأخر ولا معرّض للخطر.')}
              </p>
            )}
          </Card>

          <Card>
            <CardHead title={m('The rest of it', 'بقية الصورة')} />
            <dl className="px-5 py-3">
              <KeyValue label={m('Revision due', 'مراجعة مستحقة')}>
                {d.study.due_count
                  ? m(`${d.study.due_count} topic(s) · ${d.study.due_minutes} min`,
                      `${d.study.due_count} موضوعاً · ${d.study.due_minutes} دقيقة`)
                  : d.study.data_quality === 'unavailable'
                    ? m('No subjects yet', 'لا مواد بعد')
                    : m('Nothing due', 'لا شيء مستحق')}
              </KeyValue>
              <KeyValue label={m('Study streak', 'تتابع الدراسة')}>
                {m(`${d.study.study_streak_days} day(s)`, `${d.study.study_streak_days} يوماً`)}
              </KeyValue>
              <KeyValue label={m('Spent this month', 'صُرف هذا الشهر')}>
                {formatMoney(d.money.month_to_date_qar)}
              </KeyValue>
              <KeyValue label={m('Due within two weeks', 'مستحق خلال أسبوعين')}>
                {d.money.due_soon.length
                  ? formatMoney(d.money.due_soon_total_qar)
                  : m('Nothing', 'لا شيء')}
              </KeyValue>
              <KeyValue label={m('Open tasks', 'مهام مفتوحة')}>
                {formatNumber(d.tasks.open_total)}
              </KeyValue>
              <KeyValue label={m('In the inbox', 'في صندوق الوارد')}>
                {formatNumber(d.tasks.inbox.length)}
              </KeyValue>
            </dl>
          </Card>

          {review.data?.had_plan ? (
            <Card>
              <CardHead
                title={m("Against today's plan", 'مقابل خطة اليوم')}
                subtitle={m(
                  'Measured from what you actually marked done.',
                  'مقيسة مما أشّرت عليه فعلاً بأنه تم.',
                )}
              />
              <dl className="px-5 py-3">
                <KeyValue label={m('Finished from the plan', 'أُنجز من الخطة')}>
                  {m(`${review.data.completed_from_plan} of ${review.data.planned_tasks}`,
                     `${review.data.completed_from_plan} من ${review.data.planned_tasks}`)}
                </KeyValue>
                <KeyValue label={m('Done off plan', 'أُنجز خارج الخطة')}>
                  {formatNumber(review.data.completed_off_plan)}
                </KeyValue>
                <KeyValue label={m('Completion', 'نسبة الإنجاز')}>
                  {review.data.completion_rate_pct === null
                    ? '—'
                    : `${formatNumber(review.data.completion_rate_pct)}%`}
                </KeyValue>
              </dl>
            </Card>
          ) : null}

          {d.housekeeping.recurring_tasks_created.length ||
          d.housekeeping.automatic_payments_recorded.length ? (
            <Note>
              {m(
                `Rolled forward for you: ${d.housekeeping.recurring_tasks_created.length} routine(s), ${d.housekeeping.automatic_payments_recorded.length} automatic payment(s).`,
                `رُحّل نيابةً عنك: ${d.housekeeping.recurring_tasks_created.length} روتيناً، و${d.housekeeping.automatic_payments_recorded.length} دفعة تلقائية.`,
              )}
            </Note>
          ) : null}
        </div>
      </div>
    </>
  );
}
