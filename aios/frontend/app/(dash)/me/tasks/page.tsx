'use client';

import { useMemo, useState } from 'react';

import {
  Badge, Button, Card, CardHead, Empty, ErrorNote, Field, Input, Loading, Note, PageHead,
  Select, Table, Tabs, Textarea, cx,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { del, patch, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Area, PersonalProfile, PersonalTask, Triage } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const AREAS: Area[] = ['life', 'study', 'business', 'money', 'admin', 'health'];
const AREA_AR: Record<string, string> = {
  life: 'الحياة', study: 'الدراسة', business: 'الأعمال',
  money: 'المال', admin: 'المعاملات', health: 'الصحة',
};
const STATUS_AR: Record<string, string> = {
  inbox: 'وارد', todo: 'للعمل', doing: 'جارية', blocked: 'متوقفة',
  done: 'منجزة', dropped: 'ملغاة',
};
const PRIORITIES = ['p0', 'p1', 'p2', 'p3'];
const PRIORITY_TONE: Record<string, 'critical' | 'serious' | 'neutral' | 'info'> = {
  p0: 'critical', p1: 'serious', p2: 'neutral', p3: 'info',
};

type View = 'open' | 'inbox' | 'done' | 'triage';

/** Weekdays as the backend counts them in `weekly:<n>`: Monday is 0. */
const WEEKDAYS: [string, string][] = [
  ['Monday', 'الاثنين'], ['Tuesday', 'الثلاثاء'], ['Wednesday', 'الأربعاء'],
  ['Thursday', 'الخميس'], ['Friday', 'الجمعة'], ['Saturday', 'السبت'], ['Sunday', 'الأحد'],
];

/** `daily` | `weekly:<0-6>` | `monthly:<1-28>` said in words, in either
 *  language. The rule itself is the backend's; only its wording lives here,
 *  so an unrecognised rule is shown verbatim rather than guessed at. */
function sayRecurrence(rule: string, ar: boolean): string {
  const r = rule.trim().toLowerCase();
  if (r === 'daily') return ar ? 'يتكرر يومياً' : 'repeats daily';
  if (r.startsWith('weekly:')) {
    const n = Number(r.slice(7));
    const day = Number.isInteger(n) ? WEEKDAYS[((n % 7) + 7) % 7] : null;
    if (day) return ar ? `يتكرر كل ${day[1]}` : `repeats every ${day[0]}`;
  }
  if (r.startsWith('monthly:')) {
    const n = Number(r.slice(8));
    if (Number.isInteger(n)) return ar ? `يتكرر يوم ${n} من كل شهر` : `repeats on day ${n}`;
  }
  return ar ? `يتكرر: ${rule}` : `repeats ${rule}`;
}

export default function TasksPage() {
  const { m, locale, tag, formatNumber } = useI18n();
  const [view, setView] = useState<View>('open');
  const [area, setArea] = useState<'' | Area>('');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({
    title: '', notes: '', area: 'life', priority: 'p2', energy: 'medium',
    estimate_minutes: 30, due_at: '',
  });

  const list = useApi<{ tasks: PersonalTask[]; count: number }>(
    `/me/tasks${area ? `?area=${area}` : ''}`,
  );
  const triage = useApi<Triage>('/me/tasks/triage');
  const profile = useApi<PersonalProfile>('/me/profile');
  const tz = profile.data?.timezone;

  /** Dates are shown in the zone the day is planned in, not the browser's. */
  const dueLabel = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    const days = Math.round((d.getTime() - Date.now()) / 86_400_000);
    const date = d.toLocaleDateString(tag, {
      day: 'numeric', month: 'short', timeZone: tz,
    });
    if (days < 0) return m(`${date} · ${-days}d late`, `${date} · متأخرة ${-days} يوماً`);
    if (days === 0) return m(`${date} · today`, `${date} · اليوم`);
    return m(`${date} · in ${days}d`, `${date} · بعد ${days} يوماً`);
  };

  const reload = () => { list.reload(); triage.reload(); };

  const create = useAction(async () => {
    await post('/me/tasks', {
      title: draft.title.trim(),
      notes: draft.notes.trim() || null,
      area: draft.area,
      priority: draft.priority,
      energy: draft.energy,
      estimate_minutes: Number(draft.estimate_minutes),
      due_at: draft.due_at ? new Date(draft.due_at).toISOString() : null,
    });
    setDraft({ ...draft, title: '', notes: '', due_at: '' });
    setOpen(false);
    reload();
  });
  const setStatus = useAction(async (id: string, status: string) => {
    await patch(`/me/tasks/${id}`, { status });
    reload();
  });
  const remove = useAction(async (id: string) => {
    await del(`/me/tasks/${id}`);
    reload();
  });

  const rows = useMemo(() => {
    const all = list.data?.tasks ?? [];
    if (view === 'inbox') return all.filter((x) => x.status === 'inbox');
    if (view === 'done') return all.filter((x) => x.status === 'done' || x.status === 'dropped');
    return all.filter((x) => ['todo', 'doing', 'blocked'].includes(x.status));
  }, [list.data, view]);

  const tri = triage.data;

  return (
    <>
      <PageHead
        title={m('Tasks', 'المهام')}
        subtitle={m(
          'Everything you are carrying, in one list. The plan is built from this.',
          'كل ما تحمله في قائمة واحدة. الخطة تُبنى من هنا.',
        )}
        right={
          <Button variant="primary" onClick={() => setOpen((v) => !v)}>
            <Icon name="plus" size={15} />
            {m('New task', 'مهمة جديدة')}
          </Button>
        }
      />

      <ErrorNote error={list.error || create.error || setStatus.error || remove.error} />

      {open ? (
        <Card className="mt-5">
          <CardHead
            title={m('Add a task', 'أضف مهمة')}
            subtitle={m(
              'An estimate in minutes is what lets the planner give it a slot.',
              'التقدير بالدقائق هو ما يتيح للمخطِّط أن يمنحها وقتاً.',
            )}
          />
          <form
            className="grid gap-4 px-5 py-4 md:grid-cols-2"
            onSubmit={(e) => { e.preventDefault(); if (draft.title.trim().length > 1) create.run(); }}
          >
            <div className="md:col-span-2">
              <Field label={m('What is it?', 'ما هي؟')}>
                <Input
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder={m(
                    'Call the supplier about the March order',
                    'اتصل بالمورّد بخصوص طلب مارس',
                  )}
                  required
                  minLength={2}
                />
              </Field>
            </div>
            <Field label={m('Area', 'المجال')}>
              <Select value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })}>
                {AREAS.map((a) => <option key={a} value={a}>{m(a, AREA_AR[a])}</option>)}
              </Select>
            </Field>
            <Field label={m('Priority', 'الأولوية')}>
              <Select value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </Field>
            <Field label={m('How long, in minutes?', 'كم تستغرق بالدقائق؟')}>
              <Input
                type="number" min={5} max={600} step={5}
                value={draft.estimate_minutes}
                onChange={(e) => setDraft({ ...draft, estimate_minutes: Number(e.target.value) })}
              />
            </Field>
            <Field label={m('Due (optional)', 'الموعد النهائي (اختياري)')}>
              <Input
                type="datetime-local"
                value={draft.due_at}
                onChange={(e) => setDraft({ ...draft, due_at: e.target.value })}
              />
            </Field>
            <div className="md:col-span-2">
              <Field label={m('Notes (optional)', 'ملاحظات (اختياري)')}>
                <Textarea
                  rows={2}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                />
              </Field>
            </div>
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit" variant="primary" loading={create.pending}>
                {m('Add it', 'أضفها')}
              </Button>
              <Button type="button" variant="quiet" onClick={() => setOpen(false)}>
                {m('Cancel', 'إلغاء')}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Tabs
          value={view}
          onChange={setView}
          options={[
            { value: 'open', label: m('Open', 'المفتوحة') },
            {
              value: 'inbox',
              label: m(
                `Inbox${tri?.inbox.length ? ` (${tri.inbox.length})` : ''}`,
                `الوارد${tri?.inbox.length ? ` (${tri.inbox.length})` : ''}`,
              ),
            },
            { value: 'done', label: m('Finished', 'المنجزة') },
            { value: 'triage', label: m('What needs sorting', 'ما يحتاج ترتيباً') },
          ]}
        />
        {view !== 'triage' ? (
          <Select
            value={area}
            onChange={(e) => setArea(e.target.value as '' | Area)}
            className="w-auto"
          >
            <option value="">{m('All areas', 'كل المجالات')}</option>
            {AREAS.map((a) => <option key={a} value={a}>{m(a, AREA_AR[a])}</option>)}
          </Select>
        ) : null}
      </div>

      {view === 'triage' ? (
        triage.loading && !tri ? <Loading /> : !tri ? <ErrorNote error={triage.error} /> : (
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            {([
              [m('Overdue', 'متأخرة'),
                tri.overdue.map((x) => m(`${x.title} — ${x.overdue_days}d late`,
                                         `${x.title} — متأخرة ${x.overdue_days} يوماً`))],
              [m('Due today', 'مستحقة اليوم'), tri.due_today.map((x) => x.title)],
              [m('Due this week', 'مستحقة هذا الأسبوع'),
                tri.due_this_week.map((x) => m(`${x.title} — in ${x.days_away}d`,
                                               `${x.title} — بعد ${x.days_away} يوماً`))],
              [m(`Waiting ${tri.thresholds.stale_after_days}+ days`,
                 `تنتظر ${tri.thresholds.stale_after_days} يوماً فأكثر`),
                tri.stale.map((x) => m(`${x.title} — ${x.age_days}d old`,
                                       `${x.title} — عمرها ${x.age_days} يوماً`))],
              [m(`Longer than ${tri.thresholds.oversized_over_minutes} min — split these`,
                 `أطول من ${tri.thresholds.oversized_over_minutes} دقيقة — جزّئها`),
                tri.oversized.map((x) => m(`${x.title} — ${x.estimate_minutes} min`,
                                           `${x.title} — ${x.estimate_minutes} دقيقة`))],
              [m('Blocked', 'متوقفة'),
                tri.blocked.map((x) => `${x.title}${x.blocked_reason ? ` — ${x.blocked_reason}` : ''}`)],
              [m('Goals with nothing to do on them', 'أهداف بلا أي مهمة'),
                tri.goals_without_tasks.map((x) => x.title)],
            ] as Array<[string, string[]]>).map(([title, items]) => (
              <Card key={title}>
                <CardHead
                  title={title}
                  right={<Badge tone={items.length ? 'warning' : 'good'}>
                    {formatNumber(items.length)}
                  </Badge>}
                />
                {items.length ? (
                  <ul className="space-y-1.5 px-5 py-3">
                    {items.map((x, i) => (
                      <li key={i} className="text-sm text-ink-2">· {x}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-5 py-4 text-sm text-ink-3">{m('Nothing here.', 'لا شيء هنا.')}</p>
                )}
              </Card>
            ))}
          </div>
        )
      ) : list.loading && !list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>{m('Nothing in this list.', 'لا شيء في هذه القائمة.')}</Empty>
      ) : (
        <Card className="mt-5">
          <Table head={[
            m('Task', 'المهمة'), m('Area', 'المجال'), m('Priority', 'الأولوية'),
            m('Est.', 'التقدير'), m('Due', 'الموعد'), '',
          ]}>
            {rows.map((x) => (
              <tr key={x.id} className="border-t border-line align-top">
                <td className="px-4 py-3">
                  <p className={cx('text-sm', x.status === 'done' ? 'text-ink-3 line-through' : 'text-ink')}>
                    {x.title}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                    <span>{m(x.status, STATUS_AR[x.status] ?? x.status)}</span>
                    {x.recurrence ? (
                      <Badge tone="info">{sayRecurrence(x.recurrence, locale === 'ar')}</Badge>
                    ) : null}
                    {x.origin_agent ? (
                      <Badge tone="neutral">{m(`from ${x.origin_agent}`, `من ${x.origin_agent}`)}</Badge>
                    ) : null}
                    {x.blocked_reason ? <span>· {x.blocked_reason}</span> : null}
                  </p>
                </td>
                <td className="px-4 py-3 text-sm text-ink-2">{m(x.area, AREA_AR[x.area] ?? x.area)}</td>
                <td className="px-4 py-3">
                  <Badge tone={PRIORITY_TONE[x.priority] ?? 'neutral'}>{x.priority}</Badge>
                </td>
                <td className="px-4 py-3 text-sm tabular text-ink-2">
                  {m(`${x.estimate_minutes}m`, `${x.estimate_minutes} د`)}
                </td>
                <td className="px-4 py-3 text-sm text-ink-2">{dueLabel(x.due_at)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-end">
                  {x.status === 'done' || x.status === 'dropped' ? (
                    <Button size="sm" variant="quiet" onClick={() => setStatus.run(x.id, 'todo')}>
                      {m('Reopen', 'أعد فتحها')}
                    </Button>
                  ) : (
                    <>
                      {x.status === 'inbox' ? (
                        <Button size="sm" variant="quiet" onClick={() => setStatus.run(x.id, 'todo')}>
                          {m('Accept', 'اقبلها')}
                        </Button>
                      ) : null}
                      <Button
                        size="sm" variant="quiet" title={m('Done', 'تم')}
                        onClick={() => setStatus.run(x.id, 'done')}
                      >
                        <Icon name="check" size={14} />
                      </Button>
                    </>
                  )}
                  <Button
                    size="sm" variant="quiet" title={m('Delete', 'حذف')}
                    onClick={() => remove.run(x.id)}
                  >
                    <Icon name="trash" size={14} />
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      <Note>
        {m(
          'Nothing here is deleted on your behalf and nothing is reordered silently — priority, deadline, age and whether a task is already started decide the order, and the plan page shows the reason beside each block.',
          'لا يُحذف شيء هنا نيابةً عنك ولا يُعاد ترتيب شيء بصمت — الأولوية والموعد والعمر وهل بدأت المهمة فعلاً هي ما يقرر الترتيب، وصفحة الخطة تعرض السبب بجانب كل فترة.',
        )}
      </Note>
    </>
  );
}
