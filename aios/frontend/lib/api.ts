'use client';

/**
 * The only place that talks to the backend.
 *
 * Everything the dashboard shows comes from these calls. There is no mock
 * layer and no decorative sample data: when a number is not available the API
 * says so and the UI renders "unavailable" rather than inventing a figure.
 */

export const TOKEN_KEY = 'aios.token';
export const USER_KEY = 'aios.user';

export type Role = 'viewer' | 'analyst' | 'operator' | 'admin' | 'owner';

export interface Me {
  id: string;
  email: string;
  role: Role;
  full_name: string | null;
  locale: string;
  business_id: string | null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  detail?: unknown;

  constructor(status: number, message: string, code?: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }

  /** The backend's 402: an owner approval is required before this can run. */
  get needsApproval() {
    return this.status === 402 || this.code === 'approval_required';
  }

  /** The backend's 501: a credential or integration is missing. */
  get notConfigured() {
    return this.status === 501 || this.code === 'not_configured';
  }
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setSession(token: string, user: Me) {
  window.localStorage.setItem(TOKEN_KEY, token);
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
}

export function getUser(): Me | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Me;
  } catch {
    return null;
  }
}

type Options = Omit<RequestInit, 'body'> & { body?: unknown; auth?: boolean };

export async function api<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const { body, auth = true, headers, ...rest } = options;
  const token = auth ? getToken() : null;

  const res = await fetch(path.startsWith('/api') ? path : `/api${path}`, {
    ...rest,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers as Record<string, string>),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });

  if (res.status === 401 && typeof window !== 'undefined') {
    clearSession();
    if (!window.location.pathname.startsWith('/login')) {
      window.location.href = '/login';
    }
  }

  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!res.ok) {
    const p = payload as Record<string, unknown> | null;
    const message =
      (p?.message as string) ||
      (typeof p?.detail === 'string' ? (p.detail as string) : null) ||
      (p?.error as string) ||
      `${res.status} ${res.statusText}`;
    throw new ApiError(res.status, message, p?.error as string | undefined, p?.detail);
  }

  return payload as T;
}

export const get = <T,>(path: string) => api<T>(path);
export const post = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: 'POST', body });
export const patch = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: 'PATCH', body });
export const put = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: 'PUT', body });
export const del = <T,>(path: string) => api<T>(path, { method: 'DELETE' });

export async function login(email: string, password: string) {
  const res = await api<{ access_token: string; user: Me }>('/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
  });
  setSession(res.access_token, res.user);
  return res;
}
