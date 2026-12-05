'use client';

import Link from 'next/link';
import React from 'react';

import { ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------ surfaces */

export function Card({
  children,
  className,
  as: As = 'section',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}) {
  return (
    <As
      className={cx(
        'rounded-2xl border border-line bg-surface shadow-card',
        className,
      )}
    >
      {children}
    </As>
  );
}

export function CardHead({
  title,
  subtitle,
  right,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold text-ink">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </header>
  );
}

export function PageHead({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle ? <p className="mt-1 max-w-2xl text-sm text-ink-2">{subtitle}</p> : null}
      </div>
      {right}
    </div>
  );
}

/* -------------------------------------------------------------------- inputs */

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'danger' | 'quiet';
  size?: 'sm' | 'md';
  loading?: boolean;
};

export function Button({
  variant = 'ghost',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-xl border font-medium transition disabled:cursor-not-allowed disabled:opacity-50';
  const sizes = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm';
  const variants = {
    primary: 'border-transparent bg-[var(--series-1)] text-white hover:brightness-110',
    ghost: 'border-line bg-surface text-ink hover:bg-surface-2',
    quiet: 'border-transparent bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink',
    danger: 'border-transparent bg-[var(--status-critical)] text-white hover:brightness-110',
  }[variant];

  return (
    <button className={cx(base, sizes, variants, className)} disabled={disabled || loading} {...rest}>
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx(
        'w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3',
        props.className,
      )}
    />
  );
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cx(
        'rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink',
        props.className,
      )}
    />
  );
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cx(
        'w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3',
        props.className,
      )}
    />
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-ink-3">{hint}</span> : null}
    </label>
  );
}

/* --------------------------------------------------------------- indicators */

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx('h-3.5 w-3.5 animate-spin', className)} viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Status colours are reserved and always ship with a label, never colour alone.
 */
export type StatusTone = 'good' | 'warning' | 'serious' | 'critical' | 'neutral' | 'info';

const TONE_STYLE: Record<StatusTone, { dot: string; text: string; bg: string }> = {
  good: { dot: 'var(--status-good)', text: 'var(--delta-up)', bg: 'color-mix(in srgb, var(--status-good) 12%, transparent)' },
  warning: { dot: 'var(--status-warning)', text: 'var(--ink)', bg: 'color-mix(in srgb, var(--status-warning) 16%, transparent)' },
  serious: { dot: 'var(--status-serious)', text: 'var(--ink)', bg: 'color-mix(in srgb, var(--status-serious) 16%, transparent)' },
  critical: { dot: 'var(--status-critical)', text: 'var(--status-critical)', bg: 'color-mix(in srgb, var(--status-critical) 12%, transparent)' },
  info: { dot: 'var(--series-1)', text: 'var(--series-1)', bg: 'color-mix(in srgb, var(--series-1) 12%, transparent)' },
  neutral: { dot: 'var(--line-strong)', text: 'var(--ink-2)', bg: 'var(--surface-2)' },
};

export function Badge({
  tone = 'neutral',
  children,
  icon,
  className,
}: {
  tone?: StatusTone;
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  const s = TONE_STYLE[tone];
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
        className,
      )}
      style={{ background: s.bg, color: s.text }}
    >
      {icon ?? <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.dot }} aria-hidden />}
      {children}
    </span>
  );
}

const AGENT_STATUS_TONE: Record<string, StatusTone> = {
  idle: 'neutral',
  working: 'info',
  reviewing: 'info',
  waiting_approval: 'warning',
  completed: 'good',
  failed: 'critical',
  paused: 'serious',
  disabled: 'neutral',
  queued: 'neutral',
  running: 'info',
  review: 'info',
  blocked: 'serious',
  cancelled: 'neutral',
  pending: 'warning',
  approved: 'good',
  rejected: 'critical',
  expired: 'neutral',
  halted: 'warning',
  identified: 'warning',
  in_progress: 'info',
  implemented: 'good',
  measured: 'good',
  verified: 'good',
  configured: 'good',
  not_configured: 'neutral',
  error: 'critical',
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const { t } = useI18n();
  const tone = AGENT_STATUS_TONE[status] ?? 'neutral';
  const label = t(`status.${status}`, status.replace(/_/g, ' '));
  return (
    <Badge tone={tone} className={className}>
      {label}
    </Badge>
  );
}

/** The data-quality label: actual, estimate, target, unavailable or demo. */
export function QualityTag({ quality }: { quality?: string | null }) {
  const { t } = useI18n();
  if (!quality) return null;
  const map: Record<string, { tone: StatusTone; label: string }> = {
    actual: { tone: 'good', label: t('common.actual') },
    estimate: { tone: 'warning', label: t('common.estimate') },
    target: { tone: 'info', label: t('common.target') },
    unavailable: { tone: 'neutral', label: t('common.unavailable') },
    seed_sample: { tone: 'serious', label: t('common.demo') },
  };
  const m = map[quality] ?? { tone: 'neutral' as StatusTone, label: quality };
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

/* ------------------------------------------------------------------- states */

export function Loading({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2 px-5 py-8 text-sm text-ink-2">
      <Spinner />
      {label ?? t('common.loading')}
    </div>
  );
}

export function Empty({ children }: { children?: React.ReactNode }) {
  const { t } = useI18n();
  return <p className="px-5 py-8 text-sm text-ink-3">{children ?? t('common.empty')}</p>;
}

export function ErrorNote({ error }: { error: ApiError | null }) {
  const { t } = useI18n();
  if (!error) return null;
  const tone: StatusTone = error.needsApproval ? 'warning' : error.notConfigured ? 'serious' : 'critical';
  const heading = error.needsApproval
    ? t('approval.required')
    : error.notConfigured
      ? t('notConfigured.title')
      : t('common.error');
  return (
    <div
      className="rounded-xl border border-line p-3 text-sm"
      style={{ background: TONE_STYLE[tone].bg }}
      role="alert"
    >
      <p className="font-medium text-ink">{heading}</p>
      <p className="mt-0.5 text-ink-2">{error.message}</p>
    </div>
  );
}

/* -------------------------------------------------------------------- tables */

export function Table({
  head,
  children,
  className,
}: {
  head: React.ReactNode[];
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('scrollbar-thin overflow-x-auto', className)}>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-start">
            {head.map((h, i) => (
              <th
                key={i}
                scope="col"
                className="whitespace-nowrap px-4 py-2.5 text-start text-xs font-semibold uppercase tracking-wide text-ink-2"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return (
    <tr
      onClick={onClick}
      className={cx(
        'border-b border-line last:border-0',
        onClick && 'cursor-pointer hover:bg-surface-2',
      )}
    >
      {children}
    </tr>
  );
}

export function Cell({
  children,
  className,
  numeric,
}: {
  children: React.ReactNode;
  className?: string;
  numeric?: boolean;
}) {
  return (
    <td className={cx('px-4 py-2.5 align-middle text-ink', numeric && 'tabular text-end', className)}>
      {children}
    </td>
  );
}

/* ------------------------------------------------------------------ misc */

export function Dot({ color, pulse }: { color: string; pulse?: boolean }) {
  return (
    <span className="relative inline-flex h-2 w-2 shrink-0">
      {pulse ? (
        <span
          className="absolute inset-0 animate-pulse-ring rounded-full"
          style={{ background: color }}
          aria-hidden
        />
      ) : null}
      <span className="relative h-2 w-2 rounded-full" style={{ background: color }} />
    </span>
  );
}

export function KeyValue({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line py-2 last:border-0">
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className="text-end text-sm text-ink">{children}</dd>
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
}) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-surface p-0.5" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-[10px] px-3 py-1.5 text-xs font-medium transition',
            o.value === value ? 'bg-surface-2 text-ink' : 'text-ink-2 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function LinkCard({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="block rounded-2xl border border-line bg-surface p-4 shadow-card transition hover:border-line-strong"
    >
      {children}
    </Link>
  );
}

export function Note({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: StatusTone }) {
  return (
    <p
      className="rounded-xl px-3 py-2 text-xs text-ink-2"
      style={{ background: TONE_STYLE[tone].bg }}
    >
      {children}
    </p>
  );
}
