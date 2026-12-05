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
const PRIORITIES = ['p0', 'p1', 'p2', 'p3'];
const PRIORITY_TONE: Record<string, 'critical' | 'serious' | 'neutral' | 'info'> = {
  p0: 'critical', p1: 'serious', p2: 'neutral', p3: 'info',
};

type View = 'open' | 'inbox' | 'done' | 'triage';

/** Dates are shown in the zone the day is planned in, not the browser's. */
function dueLabel(iso: string | null, timeZone?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  const days = Math.round((d.getTime() - Date.now()) / 86_400_000);
  const date = d.toLocaleDateString([], { day: 'numeric', month: 'short', timeZone });
  if (days < 0) return `${date} · ${-days}d late`;
  if (days === 0) return `${date} · today`;
  return `${date} · in ${days}d`;
}

export default function TasksPage() {
  const { t } = useI18n();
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
        title="Tasks"
        subtitle="Everything you are carrying, in one list. The plan is built from this."
        right={
          <Button variant="primary" onClick={() => setOpen((v) => !v)}>
            <Icon name="plus" size={15} />
            New task
          </Button>
        }
      />

      <ErrorNote error={list.error || create.error || setStatus.error || remove.error} />

      {open ? (
        <Card className="mt-5">
          <CardHead title="Add a task" subtitle="An estimate in minutes is what lets the planner give it a slot." />
          <form
            className="grid gap-4 px-5 py-4 md:grid-cols-2"
            onSubmit={(e) => { e.preventDefault(); if (draft.title.trim().length > 1) create.run(); }}
          >
            <div className="md:col-span-2"><Field label="What is it?">
              <Input
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="Call the supplier about the March order"
                required
                minLength={2}
              />
            </Field></div>
            <Field label="Area">
              <Select value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })}>
                {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
              </Select>
            </Field>
            <Field label="Priority">
              <Select value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </Field>
            <Field label="How long, in minutes?">
              <Input
                type="number" min={5} max={600} step={5}
                value={draft.estimate_minutes}
                onChange={(e) => setDraft({ ...draft, estimate_minutes: Number(e.target.value) })}
              />
            </Field>
            <Field label="Due (optional)">
              <Input
                type="datetime-local"
                value={draft.due_at}
                onChange={(e) => setDraft({ ...draft, due_at: e.target.value })}
              />
            </Field>
            <div className="md:col-span-2"><Field label="Notes (optional)">
              <Textarea
                rows={2}
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              />
            </Field></div>
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit" variant="primary" loading={create.pending}>Add it</Button>
              <Button type="button" variant="quiet" onClick={() => setOpen(false)}>
                {t('common.cancel')}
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
            { value: 'open', label: 'Open' },
            { value: 'inbox', label: `Inbox${tri?.inbox.length ? ` (${tri.inbox.length})` : ''}` },
            { value: 'done', label: 'Finished' },
            { value: 'triage', label: 'What needs sorting' },
          ]}
        />
        {view !== 'triage' ? (
          <Select
            value={area}
            onChange={(e) => setArea(e.target.value as '' | Area)}
            className="w-auto"
          >
            <option value="">All areas</option>
            {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
          </Select>
        ) : null}
      </div>

      {view === 'triage' ? (
        triage.loading && !tri ? <Loading /> : !tri ? <ErrorNote error={triage.error} /> : (
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            {([
              ['Overdue', tri.overdue.map((x) => `${x.title} — ${x.overdue_days}d late`)],
              ['Due today', tri.due_today.map((x) => x.title)],
              ['Due this week', tri.due_this_week.map((x) => `${x.title} — in ${x.days_away}d`)],
              [`Waiting ${tri.thresholds.stale_after_days}+ days`, tri.stale.map((x) => `${x.title} — ${x.age_days}d old`)],
              [`Longer than ${tri.thresholds.oversized_over_minutes} min — split these`,
                tri.oversized.map((x) => `${x.title} — ${x.estimate_minutes} min`)],
              ['Blocked', tri.blocked.map((x) => `${x.title}${x.blocked_reason ? ` — ${x.blocked_reason}` : ''}`)],
              ['Goals with nothing to do on them', tri.goals_without_tasks.map((x) => x.title)],
            ] as Array<[string, string[]]>).map(([title, items]) => (
              <Card key={title}>
                <CardHead title={title} right={<Badge tone={items.length ? 'warning' : 'good'}>{items.length}</Badge>} />
                {items.length ? (
                  <ul className="space-y-1.5 px-5 py-3">
                    {items.map((x, i) => (
                      <li key={i} className="text-sm text-ink-2">· {x}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-5 py-4 text-sm text-ink-3">Nothing here.</p>
                )}
              </Card>
            ))}
          </div>
        )
      ) : list.loading && !list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty>Nothing in this list.</Empty>
      ) : (
        <Card className="mt-5">
          <Table head={['Task', 'Area', 'Priority', 'Est.', 'Due', '']}>
            {rows.map((x) => (
              <tr key={x.id} className="border-t border-line align-top">
                <td className="px-4 py-3">
                  <p className={cx('text-sm', x.status === 'done' ? 'text-ink-3 line-through' : 'text-ink')}>
                    {x.title}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                    <span>{x.status}</span>
                    {x.recurrence ? <Badge tone="info">repeats {x.recurrence}</Badge> : null}
                    {x.origin_agent ? <Badge tone="neutral">from {x.origin_agent}</Badge> : null}
                    {x.blocked_reason ? <span>· {x.blocked_reason}</span> : null}
                  </p>
                </td>
                <td className="px-4 py-3 text-sm text-ink-2">{x.area}</td>
                <td className="px-4 py-3">
                  <Badge tone={PRIORITY_TONE[x.priority] ?? 'neutral'}>{x.priority}</Badge>
                </td>
                <td className="px-4 py-3 text-sm tabular text-ink-2">{x.estimate_minutes}m</td>
                <td className="px-4 py-3 text-sm text-ink-2">{dueLabel(x.due_at, tz)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-end">
                  {x.status === 'done' || x.status === 'dropped' ? (
                    <Button size="sm" variant="quiet" onClick={() => setStatus.run(x.id, 'todo')}>
                      Reopen
                    </Button>
                  ) : (
                    <>
                      {x.status === 'inbox' ? (
                        <Button size="sm" variant="quiet" onClick={() => setStatus.run(x.id, 'todo')}>
                          Accept
                        </Button>
                      ) : null}
                      <Button size="sm" variant="quiet" title="Done" onClick={() => setStatus.run(x.id, 'done')}>
                        <Icon name="check" size={14} />
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="quiet" title="Delete" onClick={() => remove.run(x.id)}>
                    <Icon name="trash" size={14} />
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      <Note>
        Nothing here is deleted on your behalf and nothing is reordered silently — priority,
        deadline, age and whether a task is already started decide the order, and the plan page
        shows the reason beside each block.
      </Note>
    </>
  );
}
