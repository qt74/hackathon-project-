'use client';

import { useState } from 'react';

import { LineChart } from '@/components/charts';
import {
  Badge, Button, Card, CardHead, Empty, ErrorNote, Field, Input, KeyValue, Loading, Note,
  PageHead, QualityTag,
} from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { del, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { AgentRunResult, StudyState } from '@/lib/types';
import { useAction, useApi } from '@/lib/useApi';

const RECALLS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'again', label: 'Again', hint: 'Could not recall it — back to tomorrow' },
  { key: 'hard', label: 'Hard', hint: 'Got there slowly' },
  { key: 'good', label: 'Good', hint: 'Recalled it' },
  { key: 'easy', label: 'Easy', hint: 'Instant' },
];

interface Topic {
  id: string; name: string; notes: string | null; confidence: number; reps: number;
  lapses: number; ease: number; interval_days: number; next_review_on: string | null;
  last_reviewed_at: string | null; status: string;
}

export default function StudyPage() {
  const { formatNumber } = useI18n();
  const study = useApi<StudyState>('/me/study');
  const sessions = useApi<{ series: Array<{ x: string; y: number }>; total_minutes: number; sessions: number }>(
    '/me/study/sessions?days=30',
  );
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const topics = useApi<{ subject: { id: string; name: string }; topics: Topic[] }>(
    subjectId ? `/me/study/subjects/${subjectId}/topics` : null,
  );
  const [newSubject, setNewSubject] = useState({ name: '', exam_date: '', weekly_target_minutes: 180 });
  const [newTopic, setNewTopic] = useState('');
  const [minutes, setMinutes] = useState(15);
  const [said, setSaid] = useState<string | null>(null);

  const reload = () => { study.reload(); sessions.reload(); topics.reload(); };

  const addSubject = useAction(async () => {
    const res = await post<{ id: string }>('/me/study/subjects', {
      name: newSubject.name.trim(),
      exam_date: newSubject.exam_date || null,
      weekly_target_minutes: Number(newSubject.weekly_target_minutes),
    });
    setNewSubject({ name: '', exam_date: '', weekly_target_minutes: 180 });
    setSubjectId(res.id);
    study.reload();
  });
  const addTopic = useAction(async () => {
    await post(`/me/study/subjects/${subjectId}/topics`, { name: newTopic.trim() });
    setNewTopic('');
    reload();
  });
  const review = useAction(async (topicId: string, recall: string) => {
    const res = await post<{ next_review_on: string; interval_days: number; confidence: number }>(
      `/me/study/topics/${topicId}/review`,
      { recall, minutes: Number(minutes) },
    );
    setSaid(`Next review in ${res.interval_days} day(s), on ${res.next_review_on}. Computed from your answer history, not chosen.`);
    reload();
  });
  const dropTopic = useAction(async (id: string) => {
    await del(`/me/study/topics/${id}`);
    reload();
  });
  const askCoach = useAction(async () => {
    const res = await post<AgentRunResult>('/me/team/study-coach/run', {});
    setSaid(res.envelope.summary);
  });

  if (study.loading && !study.data) return <Loading />;
  if (!study.data) return <ErrorNote error={study.error} />;
  const s = study.data;

  return (
    <>
      <PageHead
        title="Study"
        subtitle="Revision dates are computed from how well you recalled each topic — the interval grows when you get it right and resets when you do not."
        right={
          <Button variant="primary" loading={askCoach.pending} onClick={() => askCoach.run()}>
            <Icon name="book" size={15} />
            Ask the Study Coach
          </Button>
        }
      />

      <ErrorNote error={study.error || addSubject.error || addTopic.error || review.error || dropTopic.error || askCoach.error} />
      {said ? <Note tone="info">{said}</Note> : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHead title="Where you stand" right={<QualityTag quality={s.data_quality} />} />
          <dl className="px-5 py-3">
            <KeyValue label="Due now">{s.due_count} topic(s) · {s.due_minutes} min</KeyValue>
            <KeyValue label="This week">
              {formatNumber(s.minutes_this_week)} of {formatNumber(s.weekly_target_minutes)} min
            </KeyValue>
            <KeyValue label="Streak">{s.study_streak_days} day(s)</KeyValue>
            <KeyValue label="Shaky topics">{s.shaky_topics.length}</KeyValue>
          </dl>
          <p className="px-5 pb-4 text-xs text-ink-3">{s.note}</p>
        </Card>

        <Card className="lg:col-span-2">
          <CardHead title="Minutes studied, last 30 days" subtitle="From the sessions you recorded." />
          <div className="px-3 pb-4 pt-2">
            {sessions.data?.series.length ? (
              <LineChart
                series={[{ name: 'Minutes', points: sessions.data.series.map((p) => ({ x: p.x, y: p.y })) }]}
                height={200}
                formatValue={(n: number) => `${n}m`}
              />
            ) : (
              <p className="px-2 py-10 text-sm text-ink-3">
                No study sessions recorded yet. Review a topic below and this fills in.
              </p>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHead
          title="Due for revision"
          subtitle="Each one is here because its computed next-review date has arrived."
          right={<Badge tone={s.due_count ? 'warning' : 'good'}>{s.due_count}</Badge>}
        />
        {s.due.length ? (
          <>
            <div className="flex items-center gap-3 border-b border-line px-5 py-3">
              <label className="text-xs text-ink-3" htmlFor="study-minutes">
                Minutes spent on this review
              </label>
              <div className="w-24">
                <Input
                  id="study-minutes" type="number" min={0} max={600} step={5}
                  value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}
                />
              </div>
            </div>
            <ul className="divide-y divide-line">
              {s.due.map((d) => (
                <li key={d.topic_id} className="px-5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-ink">{d.name}</p>
                      <p className="mt-0.5 text-xs text-ink-3">
                        {d.subject} · confidence {d.confidence}/5 · {d.reps} review(s)
                        {d.lapses ? ` · ${d.lapses} lapse(s)` : ''}
                        {d.never_reviewed ? ' · never reviewed' : d.overdue_days !== null ? ` · ${d.overdue_days}d overdue` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {RECALLS.map((r) => (
                        <Button
                          key={r.key} size="sm" variant="quiet" title={r.hint}
                          onClick={() => review.run(d.topic_id, r.key)}
                        >
                          {r.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Empty>Nothing is due today.</Empty>
        )}
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHead title="Subjects" subtitle="Pick one to manage its topics." />
          {s.subjects.length ? (
            <ul className="divide-y divide-line">
              {s.subjects.map((sub) => (
                <li
                  key={sub.subject_id}
                  className="flex cursor-pointer items-start gap-3 px-5 py-3 hover:bg-surface-2"
                  onClick={() => setSubjectId(sub.subject_id)}
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                      {sub.name}
                      {sub.days_to_exam !== null ? (
                        <Badge tone={sub.days_to_exam <= 14 ? 'serious' : 'info'}>
                          exam in {sub.days_to_exam}d
                        </Badge>
                      ) : null}
                      {sub.due_now ? <Badge tone="warning">{sub.due_now} due</Badge> : null}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      {sub.topics} topic(s) · {sub.topics_shaky} shaky ·{' '}
                      {sub.minutes_this_week}/{sub.weekly_target_minutes} min this week
                      {sub.target_met_pct !== null ? ` (${sub.target_met_pct}%)` : ''}
                    </p>
                  </div>
                  <QualityTag quality={sub.data_quality} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No subjects yet. Add one on the right.</Empty>
          )}
        </Card>

        <Card>
          <CardHead title="Add a subject" />
          <form
            className="space-y-4 px-5 py-4"
            onSubmit={(e) => { e.preventDefault(); if (newSubject.name.trim()) addSubject.run(); }}
          >
            <Field label="Name">
              <Input value={newSubject.name} required
                     onChange={(e) => setNewSubject({ ...newSubject, name: e.target.value })} />
            </Field>
            <Field label="Exam date (optional)">
              <Input type="date" value={newSubject.exam_date}
                     onChange={(e) => setNewSubject({ ...newSubject, exam_date: e.target.value })} />
            </Field>
            <Field label="Weekly target, minutes">
              <Input type="number" min={0} max={3000} step={30} value={newSubject.weekly_target_minutes}
                     onChange={(e) => setNewSubject({ ...newSubject, weekly_target_minutes: Number(e.target.value) })} />
            </Field>
            <Button type="submit" variant="primary" loading={addSubject.pending}>Add subject</Button>
          </form>
        </Card>
      </div>

      {subjectId && topics.data ? (
        <Card className="mt-5">
          <CardHead
            title={`Topics in ${topics.data.subject.name}`}
            subtitle="Interval and ease are the computed state of your recall for each topic."
            right={<Button size="sm" variant="quiet" onClick={() => setSubjectId(null)}>Close</Button>}
          />
          <form
            className="flex items-end gap-2 border-b border-line px-5 py-3"
            onSubmit={(e) => { e.preventDefault(); if (newTopic.trim()) addTopic.run(); }}
          >
            <div className="flex-1">
              <Field label="Add a topic">
                <Input value={newTopic} onChange={(e) => setNewTopic(e.target.value)}
                       placeholder="Chapter 4 — pricing elasticity" required />
              </Field>
            </div>
            <Button type="submit" variant="primary" loading={addTopic.pending}>
              <Icon name="plus" size={14} />
            </Button>
          </form>
          {topics.data.topics.length ? (
            <ul className="divide-y divide-line">
              {topics.data.topics.map((tp) => (
                <li key={tp.id} className="flex items-start gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-ink">{tp.name}</p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      confidence {tp.confidence}/5 · interval {tp.interval_days}d · ease{' '}
                      {tp.ease.toFixed(2)} · {tp.reps} review(s)
                      {tp.lapses ? ` · ${tp.lapses} lapse(s)` : ''}
                      {tp.next_review_on ? ` · next ${tp.next_review_on}` : ' · never reviewed'}
                    </p>
                  </div>
                  <Button size="sm" variant="quiet" title="Delete" onClick={() => dropTopic.run(tp.id)}>
                    <Icon name="trash" size={14} />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No topics yet in this subject.</Empty>
          )}
        </Card>
      ) : null}
    </>
  );
}
