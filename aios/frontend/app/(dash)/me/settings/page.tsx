'use client';

import { useEffect, useState } from 'react';

import {
  Button, Card, CardHead, ErrorNote, Field, Input, Loading, Note, PageHead, Select, cx,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { post, put } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { PersonalProfile } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const WEEKDAY_AR = ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'];
const STARTER_AR: Record<string, string> = {
  tasks: 'مهمة', goals: 'هدفاً', subjects: 'مادة', topics: 'موضوعاً',
  commitments: 'التزاماً', expenses: 'مصروفاً',
};

export default function MeSettingsPage() {
  const { m, locale } = useI18n();
  const profile = useApi<PersonalProfile>('/me/profile');
  const [form, setForm] = useState<PersonalProfile | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (profile.data) setForm(profile.data);
  }, [profile.data]);

  const save = useAction(async () => {
    if (!form) return;
    await put('/me/profile', {
      display_name: form.display_name || null,
      timezone: form.timezone,
      locale: form.locale,
      day_start: form.day_start,
      day_end: form.day_end,
      deep_work_start: form.deep_work_start || null,
      deep_work_end: form.deep_work_end || null,
      focus_block_minutes: form.focus_block_minutes,
      break_minutes: form.break_minutes,
      study_minutes_target: form.study_minutes_target,
      rest_days: form.rest_days,
      monthly_budget_qar: form.monthly_budget_qar,
    });
    setSaved(m(
      'Saved. Tomorrow’s plan is built from these hours.',
      'حُفظ. خطة الغد تُبنى على هذه الساعات.',
    ));
    profile.reload();
  });
  const seed = useAction(async () => {
    const res = await post<{ starter?: Record<string, number | string> }>(
      `/me/setup?with_examples=true&lang=${locale}`, {},
    );
    const starter = res.starter ?? {};
    if (typeof starter.skipped === 'string') {
      setSaved(m(
        `No examples added — ${starter.skipped}.`,
        'لم تُضف أمثلة — مساحة العمل تحتوي مهام بالفعل.',
      ));
      return;
    }
    const rows = Object.entries(starter).filter(([, v]) => typeof v === 'number' && v > 0);
    const added = rows
      .map(([k, v]) => (locale === 'ar' ? `${v} ${STARTER_AR[k] ?? k}` : `${v} ${k}`))
      .join('، ');
    setSaved(
      added
        ? m(
            `Added ${added}. Every row is titled "Example" — delete them once you have your own.`,
            `أُضيف ${added}. كل سطر منها معنون بـ «Example» — احذفها متى صار لديك ما يخصك.`,
          )
        : m(
            'Your ten assistants are installed. No examples were needed.',
            'نُصّب مساعدوك العشرة. ولم تكن هناك حاجة إلى أمثلة.',
          ),
    );
  });

  if (profile.loading && !form) return <Loading />;
  if (!form) return <ErrorNote error={profile.error} />;

  const toggleRest = (i: number) =>
    setForm({
      ...form,
      rest_days: form.rest_days.includes(i)
        ? form.rest_days.filter((d) => d !== i)
        : [...form.rest_days, i].sort((a, b) => a - b),
    });

  return (
    <>
      <PageHead
        title={m('How my day works', 'كيف يسير يومي')}
        subtitle={m(
          'The planner only puts work inside these hours. Change them and the plan changes with them — nothing is assumed about your day.',
          'لا يضع المخطِّط عملاً إلا داخل هذه الساعات. غيّرها تتغير الخطة معها — ولا يُفترض شيء عن يومك.',
        )}
      />

      <ErrorNote error={profile.error || save.error || seed.error} />
      {saved ? <Note tone="info">{saved}</Note> : null}

      <form
        className="mt-5 grid gap-5 lg:grid-cols-2"
        onSubmit={(e) => { e.preventDefault(); save.run(); }}
      >
        <Card>
          <CardHead title={m('You', 'أنت')} />
          <div className="space-y-4 px-5 py-4">
            <Field label={m('What should it call you?', 'بماذا يناديك؟')}>
              <Input
                value={form.display_name ?? ''}
                onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                placeholder={m('Your first name', 'اسمك الأول')}
              />
            </Field>
            <Field
              label={m('Time zone', 'المنطقة الزمنية')}
              hint={m(
                'Every date and plan is computed in this zone.',
                'كل تاريخ وكل خطة تُحسب بهذه المنطقة.',
              )}
            >
              <Input
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                placeholder="Asia/Qatar"
              />
            </Field>
            <Field label={m('Language your assistants write in', 'اللغة التي يكتب بها مساعدوك')}>
              <Select value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value })}>
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </Select>
            </Field>
            <Field
              label={m('Monthly spending budget (QAR)', 'موازنة الإنفاق الشهرية (ر.ق)')}
              hint={m(
                'Leave empty and the money page says the budget is unavailable rather than inventing one.',
                'اتركها فارغة فتقول صفحة المال إن الموازنة غير متوفرة بدل أن تخترع رقماً.',
              )}
            >
              <Input
                type="number" min={0} step={50}
                value={form.monthly_budget_qar ?? ''}
                onChange={(e) => setForm({
                  ...form,
                  monthly_budget_qar: e.target.value === '' ? null : Number(e.target.value),
                })}
              />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHead title={m('Your hours', 'ساعاتك')} />
          <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
            <Field label={m('Day starts', 'يبدأ اليوم')}>
              <Input type="time" value={form.day_start}
                     onChange={(e) => setForm({ ...form, day_start: e.target.value })} />
            </Field>
            <Field label={m('Day ends', 'ينتهي اليوم')}>
              <Input type="time" value={form.day_end}
                     onChange={(e) => setForm({ ...form, day_end: e.target.value })} />
            </Field>
            <Field
              label={m('Best thinking from', 'أفضل تركيز من')}
              hint={m('Hard work is placed here first.', 'يوضع العمل الثقيل هنا أولاً.')}
            >
              <Input type="time" value={form.deep_work_start ?? ''}
                     onChange={(e) => setForm({ ...form, deep_work_start: e.target.value })} />
            </Field>
            <Field label={m('…until', '…حتى')}>
              <Input type="time" value={form.deep_work_end ?? ''}
                     onChange={(e) => setForm({ ...form, deep_work_end: e.target.value })} />
            </Field>
            <Field label={m('Focus block, minutes', 'فترة التركيز بالدقائق')}>
              <Input type="number" min={10} max={240} step={5} value={form.focus_block_minutes}
                     onChange={(e) => setForm({ ...form, focus_block_minutes: Number(e.target.value) })} />
            </Field>
            <Field label={m('Break between blocks, minutes', 'الاستراحة بين الفترات بالدقائق')}>
              <Input type="number" min={0} max={60} step={5} value={form.break_minutes}
                     onChange={(e) => setForm({ ...form, break_minutes: Number(e.target.value) })} />
            </Field>
            <Field label={m('Study target a day, minutes', 'هدف الدراسة اليومي بالدقائق')}>
              <Input type="number" min={0} max={600} step={15} value={form.study_minutes_target}
                     onChange={(e) => setForm({ ...form, study_minutes_target: Number(e.target.value) })} />
            </Field>
          </div>

          <div className="border-t border-line px-5 py-4">
            <p className="text-xs font-medium text-ink">{m('Rest days', 'أيام الراحة')}</p>
            <p className="mt-0.5 text-xs text-ink-3">
              {m(
                'Nothing is scheduled on these — fixed commitments still show.',
                'لا يُجدول فيها شيء — وتبقى المواعيد الثابتة ظاهرة.',
              )}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {form.weekday_names.map((name, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => toggleRest(i)}
                  aria-pressed={form.rest_days.includes(i)}
                  className={cx(
                    'rounded-xl px-3 py-1.5 text-xs font-medium transition',
                    form.rest_days.includes(i)
                      ? 'bg-surface-2 text-ink ring-1 ring-line-strong'
                      : 'text-ink-3 hover:bg-surface-2',
                  )}
                >
                  {m(name, WEEKDAY_AR[i] ?? name)}
                </button>
              ))}
            </div>
          </div>
        </Card>

        <div className="flex gap-2 lg:col-span-2">
          <Button type="submit" variant="primary" loading={save.pending}>
            <Icon name="check" size={15} /> {m('Save', 'حفظ')}
          </Button>
          <Button
            type="button" variant="quiet" loading={seed.pending}
            onClick={() => seed.run()}
            title={m(
              'Adds a few rows titled Example, only if your lists are empty',
              'يضيف بضعة أسطر معنونة بـ Example، وذلك فقط إن كانت قوائمك فارغة',
            )}
          >
            <Icon name="sparkle" size={15} /> {m('Add example rows', 'أضف أسطر أمثلة')}
          </Button>
        </div>
      </form>

      <Note>
        {m(
          'Your tasks, study, money and plans are yours alone: they are stored against your login, not against the business, so no one else who can sign in to the company side can read them.',
          'مهامك ودراستك ومالك وخططك لك وحدك: فهي محفوظة باسم حسابك لا باسم الأعمال، فلا يستطيع أحد ممن يدخلون جانب الشركة قراءتها.',
        )}
      </Note>
    </>
  );
}
