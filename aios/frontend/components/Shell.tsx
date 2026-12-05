'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';

import { clearSession, getToken, getUser, type Me } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { NAV } from '@/lib/nav';
import { useTheme } from '@/lib/theme';
import { useApi } from '@/lib/useApi';

import { ActivityRail } from './ActivityRail';
import { Badge, Button, Dot, cx } from './ui';
import { Icon } from './ui/Icon';

interface Health {
  ok: boolean;
  running_offline: boolean;
  emergency_stop: boolean;
  providers_configured: string[];
}

interface ApprovalsHead {
  pending_count: number;
  pending_cost_qar: number;
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { t, locale, toggleLocale, formatMoney } = useI18n();
  const { theme, setTheme } = useTheme();
  const [user, setUser] = useState<Me | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      router.replace('/login');
      return;
    }
    setUser(getUser());
  }, [router]);

  const health = useApi<Health>('/health', 30_000);
  const approvals = useApi<ApprovalsHead>('/approvals?status=pending', 20_000);

  useEffect(() => setNavOpen(false), [path]);

  const signOut = () => {
    clearSession();
    router.replace('/login');
  };

  return (
    <div className="min-h-dvh bg-plane">
      {/* top bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur">
        <div className="flex h-14 items-center gap-3 px-4">
          <button
            className="rounded-xl p-2 text-ink-2 hover:bg-surface-2 lg:hidden"
            onClick={() => setNavOpen((v) => !v)}
            aria-label={t('common.details')}
          >
            <Icon name={navOpen ? 'x' : 'menu'} size={18} />
          </button>

          <Link href="/command" className="flex items-center gap-2.5">
            <span
              className="grid h-8 w-8 place-items-center rounded-xl text-white"
              style={{ background: 'var(--series-1)' }}
            >
              <Icon name="brain" size={18} />
            </span>
            <span className="hidden text-sm font-semibold text-ink sm:block">{t('app.name')}</span>
          </Link>

          <div className="ms-auto flex items-center gap-2">
            {health.data?.emergency_stop ? (
              <Badge tone="critical" icon={<Icon name="stop" size={13} />}>
                Emergency stop
              </Badge>
            ) : null}
            {health.data?.running_offline ? (
              <Link href="/settings" className="hidden sm:block">
                <Badge tone="serious" icon={<Icon name="alert" size={13} />}>
                  {t('offline.title')}
                </Badge>
              </Link>
            ) : null}
            {approvals.data && approvals.data.pending_count > 0 ? (
              <Link href="/approvals">
                <Badge tone="warning" icon={<Icon name="check" size={13} />}>
                  {approvals.data.pending_count} · {formatMoney(approvals.data.pending_cost_qar)}
                </Badge>
              </Link>
            ) : null}

            <Button
              size="sm"
              variant="quiet"
              onClick={toggleLocale}
              title="English / العربية"
              aria-label="Switch language"
            >
              <Icon name="globe" size={15} />
              <span className="font-semibold">{locale === 'en' ? 'ع' : 'EN'}</span>
            </Button>

            <Button
              size="sm"
              variant="quiet"
              onClick={() => setTheme(theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark')}
              title={t(`theme.${theme}`)}
              aria-label={t(`theme.${theme}`)}
            >
              <Icon name={theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'gear'} size={15} />
            </Button>

            <Button
              size="sm"
              variant="quiet"
              onClick={() => setRailOpen((v) => !v)}
              className="hidden xl:inline-flex"
              title={t('nav.activity')}
            >
              <Icon name="pulse" size={15} />
            </Button>

            <div className="hidden items-center gap-2 border-s border-line ps-3 md:flex">
              <div className="text-end">
                <p className="text-xs font-medium text-ink">{user?.full_name || user?.email}</p>
                <p className="text-[11px] uppercase tracking-wide text-ink-3">{user?.role}</p>
              </div>
              <Button size="sm" variant="quiet" onClick={signOut}>
                {t('auth.signOut')}
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="flex">
        {/* sidebar */}
        <nav
          className={cx(
            'fixed inset-y-14 z-20 w-64 shrink-0 overflow-y-auto border-e border-line bg-surface px-3 py-4 transition-transform lg:static lg:inset-auto lg:block lg:h-[calc(100dvh-3.5rem)] lg:translate-x-0 scrollbar-thin',
            navOpen ? 'translate-x-0' : 'ltr:-translate-x-full rtl:translate-x-full lg:translate-x-0',
          )}
          style={{ insetInlineStart: 0 }}
        >
          {NAV.map((group) => (
            <div key={group.key} className="mb-5">
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                {t(group.key)}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = path === item.href || path.startsWith(`${item.href}/`);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={cx(
                          'flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition',
                          active
                            ? 'bg-surface-2 font-medium text-ink'
                            : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                        )}
                        aria-current={active ? 'page' : undefined}
                      >
                        <Icon name={item.icon} size={16} />
                        <span className="truncate">{t(item.key)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="mt-6 rounded-xl border border-line p-3">
            <p className="flex items-center gap-2 text-xs font-medium text-ink">
              <Dot color={health.data?.ok ? 'var(--status-good)' : 'var(--status-critical)'} pulse={health.data?.ok} />
              {health.data?.ok ? 'Backend connected' : 'Backend unreachable'}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
              {health.data?.providers_configured?.length
                ? `Providers: ${health.data.providers_configured.join(', ')}`
                : 'Deterministic engine only — no provider key configured.'}
            </p>
          </div>
        </nav>

        {navOpen ? (
          <button
            className="fixed inset-0 z-10 bg-black/20 lg:hidden"
            onClick={() => setNavOpen(false)}
            aria-label={t('common.close')}
          />
        ) : null}

        <main className="min-w-0 flex-1 px-4 py-6 lg:px-8">{children}</main>

        {railOpen ? (
          <aside className="hidden w-80 shrink-0 border-s border-line bg-surface xl:block">
            <div className="sticky top-14 h-[calc(100dvh-3.5rem)] overflow-hidden">
              <ActivityRail />
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
