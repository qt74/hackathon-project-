'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, get } from './api';

export interface ApiState<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Fetch one endpoint and keep it fresh.
 *
 * `refreshMs` polls; the live activity feed uses server-sent events instead,
 * so only pages whose numbers drift need a poll at all.
 */
export function useApi<T>(path: string | null, refreshMs = 0): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const alive = useRef(true);

  const load = useCallback(async () => {
    if (!path) return;
    try {
      const res = await get<T>(path);
      if (!alive.current) return;
      setData(res);
      setError(null);
    } catch (e) {
      if (!alive.current) return;
      setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    alive.current = true;
    setLoading(Boolean(path));
    load();
    return () => {
      alive.current = false;
    };
  }, [load, path]);

  useEffect(() => {
    if (!refreshMs || !path) return;
    const id = window.setInterval(load, refreshMs);
    return () => window.clearInterval(id);
  }, [load, refreshMs, path]);

  return { data, error, loading, reload: load };
}

/** A mutation with its own pending and error state, for buttons. */
export function useAction<Args extends unknown[], R>(
  fn: (...args: Args) => Promise<R>,
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const run = useCallback(
    async (...args: Args) => {
      setPending(true);
      setError(null);
      try {
        return await fn(...args);
      } catch (e) {
        const err = e instanceof ApiError ? e : new ApiError(0, String(e));
        setError(err);
        throw err;
      } finally {
        setPending(false);
      }
    },
    [fn],
  );

  return { run, pending, error, clearError: () => setError(null) };
}
