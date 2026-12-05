'use client';

import { useEffect, useRef, useState } from 'react';

import { getToken } from './api';

export interface LiveEvent {
  id?: string;
  event_type: string;
  message: string;
  level?: string;
  agent_slug?: string | null;
  department_key?: string | null;
  task_id?: string | null;
  data?: Record<string, unknown>;
  created_at?: string;
}

/**
 * The live activity feed.
 *
 * The backend streams server-sent events, but the stream is authenticated and
 * `EventSource` cannot send an Authorization header — so this reads the stream
 * with `fetch` and parses the SSE framing itself, which keeps the token out of
 * the URL and out of server logs. Events are real backend events; nothing here
 * invents activity to make the screen look busy.
 */
export function useLiveEvents(max = 120) {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const retry = useRef(0);

  useEffect(() => {
    const token = getToken();
    if (!token) return;

    let stop = false;
    let controller: AbortController | null = null;
    let timer: number | undefined;

    const run = async () => {
      while (!stop) {
        controller = new AbortController();
        try {
          const res = await fetch('/api/activity/stream', {
            headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
            signal: controller.signal,
            cache: 'no-store',
          });
          if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);

          setConnected(true);
          retry.current = 0;

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (!stop) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            let split = buffer.indexOf('\n\n');
            while (split !== -1) {
              const frame = buffer.slice(0, split);
              buffer = buffer.slice(split + 2);
              split = buffer.indexOf('\n\n');

              const dataLines = frame
                .split('\n')
                .filter((l) => l.startsWith('data:'))
                .map((l) => l.slice(5).trim());
              if (!dataLines.length) continue; // a keep-alive comment
              try {
                const parsed = JSON.parse(dataLines.join('\n')) as LiveEvent;
                if (parsed.event_type === 'stream.open') continue;
                setEvents((prev) => [parsed, ...prev].slice(0, max));
              } catch {
                // A malformed frame is skipped rather than breaking the feed.
              }
            }
          }
        } catch {
          // fall through to the backoff below
        }

        setConnected(false);
        if (stop) return;
        retry.current = Math.min(retry.current + 1, 6);
        const wait = 500 * 2 ** (retry.current - 1);
        await new Promise<void>((resolve) => {
          timer = window.setTimeout(resolve, wait);
        });
      }
    };

    run();

    return () => {
      stop = true;
      controller?.abort();
      if (timer) window.clearTimeout(timer);
    };
  }, [max]);

  return { events, connected };
}
