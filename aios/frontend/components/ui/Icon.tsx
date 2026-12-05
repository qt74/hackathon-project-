'use client';

import React from 'react';

/** One stroke weight, one set of shapes, no icon font to load. */
const PATHS: Record<string, React.ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>,
  network: <><circle cx="12" cy="5" r="2.5" /><circle cx="5" cy="19" r="2.5" /><circle cx="19" cy="19" r="2.5" /><path d="M12 7.5v4m0 0-5.5 5m5.5-5 5.5 5" /></>,
  users: <><circle cx="9" cy="8" r="3" /><path d="M3.5 20a5.5 5.5 0 0 1 11 0" /><path d="M16 5.5a3 3 0 0 1 0 5.8" /><path d="M17.5 14.2A5.5 5.5 0 0 1 20.5 19" /></>,
  chart: <><path d="M4 20V10m5 10V4m5 16v-7m5 7V8" /></>,
  target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.5" /></>,
  sparkle: <><path d="M12 3l1.8 4.9L19 9.7l-4.2 2.6L13.4 18 12 13.6 8.6 18l-1.4-5.7L3 9.7l5.2-1.8L12 3z" /></>,
  megaphone: <><path d="M4 10v4l12 5V5L4 10z" /><path d="M16 9.5a3 3 0 0 1 0 5" /></>,
  cart: <><circle cx="9" cy="19" r="1.6" /><circle cx="17" cy="19" r="1.6" /><path d="M3 4h2l2.4 10.2h10.1L20 7H6" /></>,
  box: <><path d="M12 3l8 4.3v9.4L12 21l-8-4.3V7.3L12 3z" /><path d="M4 7.3l8 4.3 8-4.3M12 11.6V21" /></>,
  coins: <><ellipse cx="12" cy="6.5" rx="7" ry="3" /><path d="M5 6.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" /><path d="M5 11.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" /></>,
  'arrow-up': <><path d="M12 20V5m0 0-6 6m6-6 6 6" /></>,
  user: <><circle cx="12" cy="8" r="3.4" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 1.8" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3.5V6m8-2.5V6" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  trash: <><path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" /><path d="M6.5 7l.8 12a1.6 1.6 0 0 0 1.6 1.5h6.2A1.6 1.6 0 0 0 16.7 19l.8-12" /></>,
  bolt: <><path d="M13.5 3 5.5 13.5h5L10 21l8-10.5h-5L13.5 3z" /></>,
  flow: <><rect x="3" y="4" width="6" height="5" rx="1.5" /><rect x="15" y="4" width="6" height="5" rx="1.5" /><rect x="9" y="15" width="6" height="5" rx="1.5" /><path d="M6 9v3h12V9M12 12v3" /></>,
  check: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></>,
  book: <><path d="M5 4.5h9a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3V4.5z" /><path d="M5 17a3 3 0 0 1 3-3h9" /></>,
  plug: <><path d="M9 3v5m6-5v5" /><path d="M6 8h12v3a6 6 0 0 1-12 0V8z" /><path d="M12 17v4" /></>,
  file: <><path d="M6 3h7l5 5v13H6z" /><path d="M13 3v5h5" /></>,
  pulse: <><path d="M3 12h4l2-5 3 10 2.5-5H21" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" /></>,
  moon: <><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.3 2.5 14.2 0 17-2.5-2.8-2.5-14.7 0-17z" /></>,
  stop: <><circle cx="12" cy="12" r="8.5" /><rect x="9" y="9" width="6" height="6" rx="1" /></>,
  play: <><path d="M8 5.5v13l10-6.5-10-6.5z" /></>,
  pause: <><rect x="8" y="5.5" width="3" height="13" rx="1" /><rect x="14" y="5.5" width="3" height="13" rx="1" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 4v4h-4" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="M15.5 15.5 20 20" /></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
  x: <><path d="M6 6l12 12M18 6 6 18" /></>,
  brain: <><path d="M9 4.5A3.5 3.5 0 0 0 5.5 8v.6A3 3 0 0 0 4 11.2a3 3 0 0 0 1.5 2.6A3.5 3.5 0 0 0 9 19.5h1V4.5H9z" /><path d="M15 4.5A3.5 3.5 0 0 1 18.5 8v.6a3 3 0 0 1 1.5 2.6 3 3 0 0 1-1.5 2.6A3.5 3.5 0 0 1 15 19.5h-1V4.5h1z" /></>,
  alert: <><path d="M12 4 3 19h18L12 4z" /><path d="M12 10v4m0 2.5v.5" /></>,
};

export function Icon({
  name,
  className,
  size = 16,
}: {
  name: string;
  className?: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {PATHS[name] ?? PATHS.grid}
    </svg>
  );
}
