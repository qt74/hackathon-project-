'use client';

import { useState } from 'react';

import {
  Badge, Button, Card, CardHead, Empty, ErrorNote, Field, Input, KeyValue, Loading, Note,
  PageHead, Select, Textarea, cx,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { del, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentRunResult, DayPlan, WeekView } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const AREAS = ['life', 'study', 'business', 'money', 'admin', 'health'];

/** A plain date (no time) is read as UTC noon so the browser's own zone cannot
 *  shift it onto the day before. */
function dayLabel(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString([], {
    day: 'numeric', month: 'short', timeZone: 'UTC',
  });
}

interface Goal {
  id: string; title: string; why: string | null; area: string; horizon: string;
  target_date: string | null; measure: string | null; status: string; progress_note: string | null;
}

function LoadBar({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-sm text-ink-3">Not computable</span>;
  const clamped = Math.min(100, pct);
  const tone = pct > 100 ? 'var(--status-critical)' : pct > 85 ? 'var(--status-warning)' : 'var(--series-1)';
  return (
    <div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full" style={{ width: `${clamped}%`, background: tone }} />
      </div>
      <p className="mt-1 text-xs text-ink-3">
        {pct}% of the week's working hours are already committed
        {pct > 100 ? ' — more is booked than the week holds' : ''}
      </p>
    </div>
  );
}

export default function PlanPage() {
  const { formatNumber } = useI18n();
  const week = useApi<WeekView>('/me/week');
  const plan = useApi<DayPlan>('/me/plan');
  const goals = useApi<{ goals: Goal[] }>('/me/goals');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ title: '', why: '', area: 'life', horizon: 'month', target_date: '' });
  const [note, setNote] = useState<string | null>(null);

  const rebuild = useAction(async () => {
    await post('/me/plan/rebuild', {});
    plan.reload();
  });
  const askPlanner = useAction(async (slug: string) => {
    const res = await post<AgentRunResult>(`/me/team/${slug}/run`, {});
    setNote(res.envelope.summary);
    week.reload();
    plan.reload();
  });
  const addGoal = useAction(async () => {
    await post('/me/goals', {
      title: draft.title.trim(),
      why: draft.why.trim() || null,
      area: draft.area,
      horizon: draft.horizon,
      target_date: draft.target_date || null,
    });
    setDraft({ ...draft, title: '', why: '', target_date: '' });
    setOpen(false);
    goals.reload();
    week.reload();
  });
  const dropGoal = useAction(async (id: string) => {
    await del(`/me/goals/${id}`);
    goals.reload();
    week.reload();
  });

  if (week.loading && !week.data) return <Loading />;
  if (!week.data) return <ErrorNote error={week.error} />;
  const w = week.data;

  return (
    <>
      <PageHead
        title="The week"
        subtitle={`${dayLabel(w.start)} – ${dayLabel(w.end)} · load computed from your own working hours`}
        right={
          <div className="flex gap-2">
            <Button variant="quiet" loading={rebuild.pending} onClick={() => rebuild.run()}>
              <Icon name="refresh" size={15} />
              Rebuild today
            </Button>
            <Button variant="primary" loading={askPlanner.pending} onClick={() => askPlanner.run('week-planner')}>
              <Icon name="calendar" size={15} />
              Ask the Week Planner
            </Button>
          </div>
        }
      />

      <ErrorNote error={week.error || rebuild.error || askPlanner.error || addGoal.error || dropGoal.error} />
      {note ? <Note tone="info">{note}</Note> : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead title="How full the week is" />
          <div className="space-y-4 px-5 py-4">
            <LoadBar pct={w.load_pct} />
            <dl>
              <KeyValue label="Working minutes in the week">{formatNumber(w.capacity_minutes)} min</KeyValue>
              <KeyValue label="Already committed">{formatNumber(w.booked_minutes)} min</KeyValue>
              <KeyValue label="Open work waiting">{formatNumber(w.backlog_minutes)} min</KeyValue>
              <KeyValue label="Overdue right now">{w.overdue_count}</KeyValue>
            </dl>
          </div>
        </Card>

        <Card>
          <CardHead title="Today, as planned" subtitle="Built from your hours, your deadlines and your estimates." />
          {plan.data ? (
            <dl className="px-5 py-3">
              <KeyValue label="Planned">{plan.data.stats.planned_minutes} min</KeyValue>
              <KeyValue label="Free left">{plan.data.stats.free_minutes_left} min</KeyValue>
              <KeyValue label="Will not be finished">
                {plan.data.stats.overflow_minutes} min
              </KeyValue>
              <KeyValue label="Blocks">{plan.data.blocks.length}</KeyValue>
            </dl>
          ) : (
            <p className="px-5 py-4 text-sm text-ink-3">No plan saved for today yet.</p>
          )}
          {plan.data ? (
            <p className="border-t border-line px-5 py-3 text-[11px] leading-relaxed text-ink-3">
              How it was decided: {plan.data.method}
            </p>
          ) : null}
        </Card>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-7">
        {w.days.map((d) => (
          <Card key={d.date} className={cx(d.is_rest_day && 'opacity-80')}>
            <div className="border-b border-line px-3 py-2">
              <p className="text-xs font-semibold text-ink">{d.weekday}</p>
              <p className="text-[11px] text-ink-3">
                {dayLabel(d.date)}
                {d.is_rest_day ? ' · rest' : ''}
              </p>
            </div>
            <div className="space-y-2 px-3 py-2.5">
              {d.commitments.map((c) => (
                <p key={c.task_id} className="text-[11px] text-ink-2">
                  <Icon name="clock" size={10} className="inline" />{' '}
                  {new Date(c.start).toLocaleTimeString([], {
                    hour: '2-digit', minute: '2-digit',
                    timeZone: plan.data?.timezone ?? undefined,
                  })}{' '}
                  {c.title}
                </p>
              ))}
              {d.due.map((x) => (
                <p key={x.task_id} className="text-[11px] text-ink-2">
                  <span className="text-ink-3">due · </span>{x.title}
                </p>
              ))}
              {!d.commitments.length && !d.due.length ? (
                <p className="text-[11px] text-ink-3">—</p>
              ) : null}
            </div>
          </Card>
        ))}
      </div>

      <Card className="mt-5">
        <CardHead
          title="Goals"
          subtitle="A goal with no task on it is drifting — the Week Planner says so rather than letting it sit."
          right={
            <Button size="sm" variant="quiet" onClick={() => setOpen((v) => !v)}>
              <Icon name="plus" size={14} /> New goal
            </Button>
          }
        />
        {open ? (
          <form
            className="grid gap-4 border-b border-line px-5 py-4 md:grid-cols-4"
            onSubmit={(e) => { e.preventDefault(); if (draft.title.trim().length > 1) addGoal.run(); }}
          >
            <div className="md:col-span-2">
              <Field label="What do you want to be true?">
                <Input
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="Open the second Elegant Baby store"
                  required minLength={2}
                />
              </Field>
            </div>
            <Field label="Area">
              <Select value={draft.area} onChange={(e) => setDraft({ ...draft, area: e.target.value })}>
                {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
              </Select>
            </Field>
            <Field label="Horizon">
              <Select value={draft.horizon} onChange={(e) => setDraft({ ...draft, horizon: e.target.value })}>
                {['week', 'month', 'quarter', 'year'].map((h) => <option key={h} value={h}>{h}</option>)}
              </Select>
            </Field>
            <Field label="Target date (optional)">
              <Input type="date" value={draft.target_date}
                     onChange={(e) => setDraft({ ...draft, target_date: e.target.value })} />
            </Field>
            <div className="md:col-span-2">
              <Field label="Why does it matter? (optional)">
                <Textarea rows={2} value={draft.why}
                          onChange={(e) => setDraft({ ...draft, why: e.target.value })} />
              </Field>
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="primary" loading={addGoal.pending}>Add</Button>
              <Button type="button" variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
          </form>
        ) : null}

        {w.goals.length ? (
          <ul className="divide-y divide-line">
            {w.goals.map((g) => {
              const adrift = w.goals_adrift.some((a) => a.goal_id === g.goal_id);
              return (
                <li key={g.goal_id} className="flex items-start gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                      {g.title}
                      <Badge tone="neutral">{g.area}</Badge>
                      {adrift ? <Badge tone="warning">no open task</Badge> : null}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      {g.open_tasks} open task(s)
                      {g.target_date ? ` · by ${g.target_date}` : ''}
                      {g.days_left !== null ? ` · ${g.days_left} day(s) left` : ''}
                      {g.progress_note ? ` · ${g.progress_note}` : ''}
                    </p>
                  </div>
                  <Button size="sm" variant="quiet" title="Delete" onClick={() => dropGoal.run(g.goal_id)}>
                    <Icon name="trash" size={14} />
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>No goals yet. Tasks without one still work — a goal only ties them together.</Empty>
        )}
      </Card>
    </>
  );
}
