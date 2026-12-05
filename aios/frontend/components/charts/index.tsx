'use client';

import React, { useId, useMemo, useRef, useState } from 'react';

import { useI18n } from '@/lib/i18n';

import { Badge, Card, CardHead, Empty, QualityTag, Tabs, cx } from '../ui';

/**
 * A small chart kit, hand-built in SVG.
 *
 * Rules it follows, from the data-visualisation method:
 *  - one y-axis, never two scales on one plot;
 *  - categorical hues assigned in fixed slot order and never cycled past eight;
 *  - a sequential ramp is one hue, light to dark;
 *  - thin marks, recessive grid, 2px lines, markers at least 8px;
 *  - a legend whenever there are two or more series, plus selective direct
 *    labels, so identity never rests on colour alone;
 *  - a hover layer by default, and a table view for every chart, which is also
 *    the relief required because four light-mode hues sit below 3:1 on white.
 */

export const SERIES = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
  'var(--series-6)',
  'var(--series-7)',
  'var(--series-8)',
] as const;

export const SEQ = ['var(--seq-100)', 'var(--seq-250)', 'var(--seq-400)', 'var(--seq-550)', 'var(--seq-700)'] as const;

export interface Point {
  x: string;
  y: number | null;
}

export interface Series {
  name: string;
  points: Point[];
  /** Slot index into the fixed categorical order. */
  slot?: number;
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
    const base = Number.isFinite(max) ? max : 0;
    return [base === 0 ? 0 : base * 0.5, base];
  }
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? mag * 10;
  const start = Math.floor(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max + step / 2; v += step) out.push(Number(v.toFixed(6)));
  // The top tick has to be at or above the largest value, or the highest point
  // is drawn outside the plot and simply disappears: 65 against ticks ending at
  // 60 cost us the only point on the study chart.
  if (out[out.length - 1] < max) out.push(Number((out[out.length - 1] + step).toFixed(6)));
  return out;
}

/* ------------------------------------------------------------- stat tiles */

export function StatTile({
  label,
  value,
  unit,
  delta,
  deltaLabel,
  quality,
  hint,
  spark,
  higherIsBetter = true,
}: {
  label: string;
  value: number | string | null | undefined;
  unit?: string;
  delta?: number | null;
  deltaLabel?: string;
  quality?: string | null;
  hint?: string;
  spark?: Array<number | null>;
  higherIsBetter?: boolean;
}) {
  const { formatNumber, t } = useI18n();
  const shown =
    value === null || value === undefined
      ? t('common.unavailable')
      : typeof value === 'number'
        ? formatNumber(value)
        : value;
  const improving = delta === null || delta === undefined ? null : higherIsBetter ? delta >= 0 : delta <= 0;

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-ink-2">{label}</p>
        <QualityTag quality={quality} />
      </div>
      <p className="mt-2 text-2xl font-semibold text-ink">
        {shown}
        {unit && value !== null && value !== undefined ? (
          <span className="ms-1 text-sm font-normal text-ink-2">{unit}</span>
        ) : null}
      </p>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="text-xs">
          {improving === null ? (
            <span className="text-ink-3">{hint ?? ''}</span>
          ) : (
            <span
              className="inline-flex items-center gap-1 font-medium"
              style={{ color: improving ? 'var(--delta-up)' : 'var(--delta-down)' }}
            >
              <span aria-hidden>{(delta ?? 0) >= 0 ? '▲' : '▼'}</span>
              {formatNumber(Math.abs(delta ?? 0))}
              {deltaLabel ? <span className="font-normal text-ink-2">{deltaLabel}</span> : null}
            </span>
          )}
        </div>
        {spark && spark.some((v) => v !== null) ? <Sparkline values={spark} /> : null}
      </div>
    </Card>
  );
}

export function Sparkline({
  values,
  color = SERIES[0],
  width = 72,
  height = 22,
}: {
  values: Array<number | null>;
  color?: string;
  width?: number;
  height?: number;
}) {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2) return null;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const step = width / (values.length - 1);
  let d = '';
  values.forEach((v, i) => {
    if (v === null) return;
    const x = i * step;
    const y = height - ((v - min) / span) * (height - 3) - 1.5;
    d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  return (
    <svg width={width} height={height} aria-hidden className="overflow-visible">
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/* ------------------------------------------------------------- line chart */

export function LineChart({
  series,
  height = 220,
  unit,
  formatValue,
}: {
  series: Series[];
  height?: number;
  unit?: string;
  formatValue?: (n: number) => string;
}) {
  const { formatNumber } = useI18n();
  const fmt = formatValue ?? ((n: number) => formatNumber(n));
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ i: number; left: number } | null>(null);
  const clipId = useId();

  const labels = series[0]?.points.map((p) => p.x) ?? [];
  const all = series.flatMap((s) => s.points.map((p) => p.y)).filter((v): v is number => v !== null);
  if (!labels.length || !all.length) return <Empty />;

  const min = Math.min(0, ...all);
  const max = Math.max(...all);
  const ticks = niceTicks(min, max);
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const ySpan = yMax - yMin || 1;

  // The left gutter is sized to the widest tick label it has to hold. A fixed
  // gutter clipped currency labels such as "QAR 1,250.00" against the edge.
  const widest = Math.max(...ticks.map((t) => fmt(t).length));
  const padL = Math.min(118, Math.max(44, Math.round(widest * 6.3) + 14));
  const padR = 14;
  const padT = 10;
  const padB = 26;
  const vbW = 640;
  const vbH = height;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const xOf = (i: number) => padL + (labels.length === 1 ? plotW / 2 : (i / (labels.length - 1)) * plotW);
  const yOf = (v: number) => padT + plotH - ((v - yMin) / ySpan) * plotH;

  const tickEvery = Math.max(1, Math.ceil(labels.length / 6));

  return (
    <div ref={wrapRef} className="relative">
      <svg
        viewBox={`0 0 ${vbW} ${vbH}`}
        className="w-full"
        style={{ height }}
        role="img"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const rel = ((e.clientX - box.left) / box.width) * vbW;
          const i = Math.round(((rel - padL) / plotW) * (labels.length - 1));
          const clamped = Math.max(0, Math.min(labels.length - 1, i));
          setHover({ i: clamped, left: ((xOf(clamped) / vbW) * box.width) });
        }}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={padL} y={padT} width={plotW} height={plotH} />
          </clipPath>
        </defs>

        {ticks.map((tv) => (
          <g key={tv}>
            <line
              x1={padL}
              x2={vbW - padR}
              y1={yOf(tv)}
              y2={yOf(tv)}
              stroke="var(--grid)"
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={yOf(tv) + 4}
              textAnchor="end"
              className="tabular"
              fontSize="11"
              fill="var(--ink-2)"
            >
              {fmt(tv)}
            </text>
          </g>
        ))}

        <line x1={padL} x2={vbW - padR} y1={padT + plotH} y2={padT + plotH} stroke="var(--axis)" strokeWidth="1" />

        {labels.map((l, i) =>
          i % tickEvery === 0 ? (
            <text key={l + i} x={xOf(i)} y={vbH - 8} textAnchor="middle" fontSize="11" fill="var(--ink-2)">
              {l}
            </text>
          ) : null,
        )}

        {hover ? (
          <line
            x1={xOf(hover.i)}
            x2={xOf(hover.i)}
            y1={padT}
            y2={padT + plotH}
            stroke="var(--line-strong)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        ) : null}

        <g clipPath={`url(#${clipId})`}>
          {series.map((s, si) => {
            const color = SERIES[(s.slot ?? si) % SERIES.length];
            // A gap in the data is a gap in the line, not a straight guess
            // across it: each run of known points is its own path.
            const runs: Array<Array<[number, number]>> = [];
            let current: Array<[number, number]> = [];
            s.points.forEach((p, i) => {
              if (p.y === null || p.y === undefined) {
                if (current.length) runs.push(current);
                current = [];
                return;
              }
              current.push([xOf(i), yOf(p.y)]);
            });
            if (current.length) runs.push(current);
            return (
              <g key={s.name}>
                {runs.map((run, ri) =>
                  // A run of one known point has no line to draw, so it is
                  // marked with a dot — otherwise the value vanishes.
                  run.length === 1 ? (
                    <circle key={ri} cx={run[0][0]} cy={run[0][1]} r="4" fill={color} />
                  ) : (
                    <path
                      key={ri}
                      d={run
                        .map(([x, y], pi) => `${pi ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
                        .join(' ')}
                      fill="none"
                      stroke={color}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ),
                )}
              </g>
            );
          })}

          {hover
            ? series.map((s, si) => {
                const p = s.points[hover.i];
                if (!p || p.y === null) return null;
                return (
                  <circle
                    key={s.name}
                    cx={xOf(hover.i)}
                    cy={yOf(p.y)}
                    r="4.5"
                    fill={SERIES[(s.slot ?? si) % SERIES.length]}
                    stroke="var(--surface)"
                    strokeWidth="2"
                  />
                );
              })
            : null}
        </g>
      </svg>

      {hover ? (
        <div
          className="pointer-events-none absolute top-1 z-10 w-max max-w-[220px] -translate-x-1/2 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-card"
          style={{ insetInlineStart: hover.left }}
        >
          <p className="mb-1 font-medium text-ink">{labels[hover.i]}</p>
          {series.map((s, si) => {
            const p = s.points[hover.i];
            return (
              <p key={s.name} className="flex items-center justify-between gap-3 text-ink-2">
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: SERIES[(s.slot ?? si) % SERIES.length] }}
                    aria-hidden
                  />
                  {s.name}
                </span>
                <span className="tabular text-ink">
                  {p?.y === null || p?.y === undefined ? '—' : fmt(p.y)}
                  {unit ? ` ${unit}` : ''}
                </span>
              </p>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------- bar chart */

export interface BarDatum {
  label: string;
  value: number;
  /** Optional: colour this bar from the status palette instead of slot 1. */
  tone?: 'good' | 'warning' | 'serious' | 'critical';
  note?: string;
}

/**
 * Ranked horizontal bars. One series, one colour — a value ramp on nominal
 * categories would double-encode length as hue.
 */
export function BarChart({
  data,
  formatValue,
  max,
  slot = 0,
}: {
  data: BarDatum[];
  formatValue?: (n: number) => string;
  max?: number;
  slot?: number;
}) {
  const { formatNumber } = useI18n();
  const fmt = formatValue ?? ((n: number) => formatNumber(n));
  const top = max ?? Math.max(...data.map((d) => Math.abs(d.value)), 1);
  if (!data.length) return <Empty />;

  const toneColor = {
    good: 'var(--status-good)',
    warning: 'var(--status-warning)',
    serious: 'var(--status-serious)',
    critical: 'var(--status-critical)',
  };

  return (
    <ul className="space-y-2.5">
      {data.map((d) => {
        const pct = Math.min(100, (Math.abs(d.value) / top) * 100);
        const color = d.tone ? toneColor[d.tone] : SERIES[slot % SERIES.length];
        return (
          <li key={d.label}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
              <span className="truncate text-ink">{d.label}</span>
              <span className="tabular shrink-0 font-medium text-ink">{fmt(d.value)}</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2" title={d.note}>
              <div
                className="h-full rounded-full"
                style={{ width: `${pct}%`, background: color, minWidth: pct > 0 ? 4 : 0 }}
              />
            </div>
            {d.note ? <p className="mt-1 text-xs text-ink-3">{d.note}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

/* --------------------------------------------------------- segmented bar */

/** Part-to-whole at a glance, up to six segments, with a 2px surface gap. */
export function SegmentedBar({
  segments,
  formatValue,
}: {
  segments: Array<{ label: string; value: number; slot?: number }>;
  formatValue?: (n: number) => string;
}) {
  const { formatNumber } = useI18n();
  const fmt = formatValue ?? ((n: number) => formatNumber(n));
  const total = segments.reduce((a, s) => a + s.value, 0);
  if (!total) return <Empty />;
  return (
    <div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full">
        {segments.map((s, i) => (
          <div
            key={s.label}
            style={{
              width: `${(s.value / total) * 100}%`,
              background: SERIES[(s.slot ?? i) % SERIES.length],
            }}
            title={`${s.label}: ${fmt(s.value)}`}
          />
        ))}
      </div>
      <ul className="mt-3 grid gap-1.5 text-xs sm:grid-cols-2">
        {segments.map((s, i) => (
          <li key={s.label} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 text-ink-2">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: SERIES[(s.slot ?? i) % SERIES.length] }}
                aria-hidden
              />
              <span className="truncate">{s.label}</span>
            </span>
            <span className="tabular shrink-0 text-ink">{fmt(s.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------ chart frame */

/**
 * Wraps a chart with its title, legend and a table view.
 *
 * The table is not optional decoration: the light-mode palette has four hues
 * below 3:1 on white, and the method's relief rule requires either visible
 * labels or a table view. Both are present here.
 */
export function ChartCard({
  title,
  subtitle,
  series,
  children,
  right,
  formatValue,
  tableRows,
}: {
  title: string;
  subtitle?: string;
  series?: Series[];
  children: React.ReactNode;
  right?: React.ReactNode;
  formatValue?: (n: number) => string;
  tableRows?: Array<{ label: string; values: Array<string | number | null> }>;
}) {
  const { t, formatNumber } = useI18n();
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const fmt = formatValue ?? ((n: number) => formatNumber(n));

  const rows = useMemo(() => {
    if (tableRows) return tableRows;
    if (!series?.length) return [];
    const labels = series[0].points.map((p) => p.x);
    return labels.map((l, i) => ({
      label: l,
      values: series.map((s) => (s.points[i]?.y === null || s.points[i]?.y === undefined ? null : fmt(s.points[i]!.y!))),
    }));
  }, [fmt, series, tableRows]);

  return (
    <Card>
      <CardHead
        title={title}
        subtitle={subtitle}
        right={
          <div className="flex items-center gap-2">
            {right}
            <Tabs
              value={view}
              onChange={setView}
              options={[
                { value: 'chart', label: t('common.chart') },
                { value: 'table', label: t('common.table') },
              ]}
            />
          </div>
        }
      />
      {series && series.length > 1 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 border-b border-line px-5 py-2 text-xs">
          {series.map((s, i) => (
            <li key={s.name} className="flex items-center gap-1.5 text-ink-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: SERIES[(s.slot ?? i) % SERIES.length] }}
                aria-hidden
              />
              {s.name}
            </li>
          ))}
        </ul>
      ) : null}
      <div className={cx('p-5', view === 'table' && 'p-0')}>
        {view === 'chart' ? (
          children
        ) : rows.length ? (
          <div className="scrollbar-thin max-h-80 overflow-auto">
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0 bg-surface">
                <tr className="border-b border-line">
                  <th className="px-4 py-2 text-start text-xs font-semibold uppercase tracking-wide text-ink-2">
                    {t('common.title')}
                  </th>
                  {(series ?? []).map((s) => (
                    <th
                      key={s.name}
                      className="px-4 py-2 text-end text-xs font-semibold uppercase tracking-wide text-ink-2"
                    >
                      {s.name}
                    </th>
                  ))}
                  {!series?.length ? (
                    <th className="px-4 py-2 text-end text-xs font-semibold uppercase tracking-wide text-ink-2">
                      {t('common.chart')}
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label} className="border-b border-line last:border-0">
                    <td className="px-4 py-2 text-ink">{r.label}</td>
                    {r.values.map((v, i) => (
                      <td key={i} className="tabular px-4 py-2 text-end text-ink">
                        {v ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty />
        )}
      </div>
    </Card>
  );
}

/** A 0–100 score, shown as an ordinal meter with its number stated.
 *  `coverage` is a percentage already (the backend returns 0–100), not a fraction. */
export function ScoreMeter({
  value,
  label,
  coverage,
}: {
  value: number | null;
  label?: string;
  coverage?: number | null;
}) {
  const { formatNumber, t } = useI18n();
  if (value === null || value === undefined) {
    return <Badge tone="neutral">{t('common.unavailable')}</Badge>;
  }
  // Ordinal ramp: one hue, light to dark, starting no lighter than step 250.
  const step = value >= 80 ? SEQ[4] : value >= 60 ? SEQ[3] : value >= 40 ? SEQ[2] : SEQ[1];
  return (
    <div className="min-w-[160px]">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="text-ink-2">{label}</span>
        <span className="tabular font-semibold text-ink">{formatNumber(value)}/100</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full" style={{ width: `${Math.max(2, value)}%`, background: step }} />
      </div>
      {coverage !== null && coverage !== undefined ? (
        <p className="mt-1 text-xs text-ink-3">
          {formatNumber(coverage, { maximumFractionDigits: 0 })}% evidence coverage
        </p>
      ) : null}
    </div>
  );
}
