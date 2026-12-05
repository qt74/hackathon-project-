'use client';

import { useRouter } from 'next/navigation';
import React, { useState } from 'react';

import { ApiError, login } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

import { Button, Card, Field, Input, Note } from '@/components/ui';
import { Icon } from '@/components/ui/Icon';

export default function LoginPage() {
  const router = useRouter();
  const { t, locale, toggleLocale } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(email.trim(), password);
      router.replace('/command');
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? t('auth.failed')
          : err instanceof ApiError
            ? err.message
            : String(err),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-plane px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span
              className="grid h-9 w-9 place-items-center rounded-xl text-white"
              style={{ background: 'var(--series-1)' }}
            >
              <Icon name="brain" size={19} />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">{t('app.short')}</p>
              <p className="text-xs text-ink-2">Elegant Baby · Qatar</p>
            </div>
          </div>
          <Button size="sm" variant="quiet" onClick={toggleLocale}>
            <Icon name="globe" size={15} />
            {locale === 'en' ? 'ع' : 'EN'}
          </Button>
        </div>

        <Card className="p-5">
          <h1 className="text-base font-semibold text-ink">{t('auth.signIn')}</h1>
          <form className="mt-4 space-y-3" onSubmit={submit}>
            <Field label={t('auth.email')}>
              <Input
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label={t('auth.password')}>
              <Input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            {error ? <Note tone="critical">{error}</Note> : null}
            <Button type="submit" variant="primary" loading={pending} className="w-full">
              {t('auth.signIn')}
            </Button>
          </form>
        </Card>

        <p className="mt-4 text-center text-xs leading-relaxed text-ink-3">
          The owner account is created by the backend&apos;s bootstrap step. Nothing in this
          dashboard spends money without an approval you grant yourself.
        </p>
      </div>
    </main>
  );
}
