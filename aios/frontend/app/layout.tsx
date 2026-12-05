import type { Metadata } from 'next';
import React from 'react';

import './globals.css';

import { I18nProvider } from '@/lib/i18n';
import { ThemeProvider } from '@/lib/theme';

export const metadata: Metadata = {
  title: 'Elegant Baby · AI Company OS',
  description:
    'The operating system for Elegant Baby: an AI CEO, 53 specialist agents, '
    + 'evidence-gated competitor intelligence, and an owner who approves every '
    + 'riyal before it is spent.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <I18nProvider>{children}</I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
