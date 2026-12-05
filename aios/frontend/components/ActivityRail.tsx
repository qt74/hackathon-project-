'use client';

import React from 'react';

import { useI18n } from '@/lib/i18n';
import { useApi } from '@/lib/useApi';
import { useLiveEvents, type LiveEvent } from '@/lib/useLiveEvents';

import { Dot, Empty, cx } from './ui';
import { Icon } from './ui/Icon';

const LEVEL_COLOR: Record<string, string> = {
  info: 'var(--series-1)',
  success: 'var(--status-good)',
  warning: 'var(--status-warning)',
  error: 'var(--status-critical)',
};

function levelColor(e: LiveEvent) {
  return LEVEL_COLOR[e.level ?? 'info'] ?? 'var(--series-1)';
}

/**
 * The live agent activity feed.
 *
 * Streamed events arrive first; the last page of history is fetched once so the
 * rail is not empty on a quiet system. Everything here is a real backend event.
 */
export function ActivityRail() {
  const { t, formatDate } = useI18n();
  const { events: live, connected } = useLiveEvents(80);
  const history = useApi<{ events: LiveEvent[] }>('/activity?limit=40');

  const seen = new Set(live.map((e) => e.id).filter(Boolean) as string[]);
  const merged = [...live, ...(history.data?.events ?? []).filter((e) => !e.id || !seen.has(e.id))].slice(0, 90);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">{t('nav.activity')}</h2>
        <span className="flex items-center gap-1.5 text-xs text-ink-2">
          <Dot color={connected ? 'var(--status-good)' : 'var(--line-strong)'} pulse={connected} />
          {connected ? 'Live' : 'Polling'}
        </span>
      </header>

      <ol className="scrollbar-thin flex-1 overflow-y-auto">
        {merged.length ? (
          merged.map((e, i) => (
            <li
              key={e.id ?? `${e.event_type}-${i}`}
              className={cx('border-b border-line px-4 py-2.5 last:border-0', i === 0 && live.length ? 'animate-fade-up' : '')}
            >
              <div className="flex items-start gap-2">
                <span className="mt-1.5">
                  <Dot color={levelColor(e)} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs leading-snug text-ink">{e.message}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-3">
                    <span className="font-medium">{e.event_type}</span>
                    {e.agent_slug ? (
                      <span className="inline-flex items-center gap-1">
                        <Icon name="users" size={11} />
                        {e.agent_slug}
                      </span>
                    ) : null}
                    {e.created_at ? <span>{formatDate(e.created_at, true)}</span> : null}
                  </p>
                </div>
              </div>
            </li>
          ))
        ) : (
          <Empty>{t('common.none')}</Empty>
        )}
      </ol>
    </div>
  );
}
