import type { Config } from 'tailwindcss';

/**
 * Colour roles come from CSS custom properties defined in globals.css, so the
 * light and dark values live in one place and the components are written
 * against roles rather than raw hex.
 */
const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        plane: 'var(--plane)',
        surface: 'var(--surface)',
        'surface-2': 'var(--surface-2)',
        ink: 'var(--ink)',
        'ink-2': 'var(--ink-2)',
        'ink-3': 'var(--ink-3)',
        line: 'var(--line)',
        'line-strong': 'var(--line-strong)',
        accent: 'var(--series-1)',
        good: 'var(--status-good)',
        warning: 'var(--status-warning)',
        serious: 'var(--status-serious)',
        critical: 'var(--status-critical)',
      },
      borderRadius: { xl: '12px', '2xl': '16px' },
      fontFamily: {
        sans: ['var(--font-ui)'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(11,11,11,0.04), 0 8px 24px -16px rgba(11,11,11,0.18)',
      },
      keyframes: {
        'flow-dash': { to: { strokeDashoffset: '-16' } },
        'fade-up': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        'pulse-ring': { '0%': { opacity: '0.5', transform: 'scale(1)' }, '100%': { opacity: '0', transform: 'scale(2.2)' } },
      },
      animation: {
        'flow-dash': 'flow-dash 1s linear infinite',
        'fade-up': 'fade-up 200ms ease-out both',
        'pulse-ring': 'pulse-ring 1.8s ease-out infinite',
      },
    },
  },
  plugins: [],
};
export default config;
