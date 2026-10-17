import forms from '@tailwindcss/forms';
import typography from '@tailwindcss/typography';
import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

/** Every colour is a CSS variable (src/styles/tokens.css) so light and dark are separately designed, never inverted. */
const token = (name: string) => `rgb(var(--color-${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['variant', ['&:where([data-theme="dark"], [data-theme="dark"] *)', '@media (prefers-color-scheme: dark) { &:where(:root:not([data-theme="light"]), :root:not([data-theme="light"]) *) }']],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      background: token('background'),
      surface: token('surface'),
      'surface-raised': token('surface-raised'),
      text: token('text'),
      'text-muted': token('text-muted'),
      border: token('border'),
      'border-strong': token('border-strong'),
      primary: { DEFAULT: token('primary'), hover: token('primary-hover'), foreground: token('primary-foreground'), ink: token('primary-ink') },
      secondary: { DEFAULT: token('secondary'), foreground: token('secondary-foreground') },
      accent: { DEFAULT: token('accent'), foreground: token('accent-foreground') },
      success: { DEFAULT: token('success'), ink: token('success-ink') },
      warning: { DEFAULT: token('warning'), ink: token('warning-ink') },
      error: { DEFAULT: token('error'), ink: token('error-ink') },
      info: { DEFAULT: token('info'), ink: token('info-ink') },
      overlay: 'rgb(var(--color-overlay) / 0.55)',
    },
    fontFamily: {
      display: ['"Instrument Serif"', '"Instrument Serif Fallback"', 'Georgia', 'serif'],
      sans: ['"Inter Variable"', '"Inter Fallback"', 'system-ui', 'sans-serif'],
      mono: ['"JetBrains Mono Variable"', '"JetBrains Mono Fallback"', 'ui-monospace', 'monospace'],
    },
    // Fluid type: clamp(min, preferred, max)
    fontSize: {
      xs: ['clamp(0.75rem, 0.73rem + 0.1vw, 0.8125rem)', { lineHeight: '1.4' }],
      sm: ['clamp(0.875rem, 0.85rem + 0.12vw, 0.9375rem)', { lineHeight: '1.5' }],
      base: ['clamp(1rem, 0.97rem + 0.15vw, 1.0625rem)', { lineHeight: '1.6' }],
      lg: ['clamp(1.125rem, 1.08rem + 0.22vw, 1.25rem)', { lineHeight: '1.5' }],
      xl: ['clamp(1.25rem, 1.15rem + 0.5vw, 1.5rem)', { lineHeight: '1.35' }],
      '2xl': ['clamp(1.5rem, 1.3rem + 1vw, 2rem)', { lineHeight: '1.25' }],
      '3xl': ['clamp(1.875rem, 1.5rem + 1.8vw, 2.75rem)', { lineHeight: '1.15' }],
      '4xl': ['clamp(2.25rem, 1.7rem + 2.8vw, 3.75rem)', { lineHeight: '1.08' }],
      '5xl': ['clamp(2.75rem, 1.9rem + 4.2vw, 5rem)', { lineHeight: '1' }],
      // Oversized display sizes: the menu-board headline voice. Instrument Serif is narrow, so these fit at 360px.
      '6xl': ['clamp(3.25rem, 1.9rem + 6.5vw, 7.5rem)', { lineHeight: '0.95' }],
      '7xl': ['clamp(3.75rem, 1.6rem + 10vw, 11rem)', { lineHeight: '0.9' }],
      mega: ['clamp(4.25rem, 1rem + 15vw, 16rem)', { lineHeight: '0.85' }],
    },
    // spacing: Tailwind default (4px base)
    // Paper is cut, not moulded: radii stay small. "full" is kept for avatars, dots and the status lamp.
    borderRadius: { none: '0', sm: '2px', DEFAULT: '4px', md: '6px', lg: '10px', full: '9999px' },
    boxShadow: {
      none: 'none',
      1: '0 1px 2px rgb(var(--shadow) / 0.08), 0 1px 1px rgb(var(--shadow) / 0.06)',
      2: '0 4px 12px rgb(var(--shadow) / 0.1), 0 2px 4px rgb(var(--shadow) / 0.06)',
      3: '0 16px 40px rgb(var(--shadow) / 0.18), 0 4px 12px rgb(var(--shadow) / 0.1)',
      // A hard offset in ink: the pressed-into-paper look of a stamp or a ticket on the rail. Used sparingly.
      stamp: '3px 3px 0 0 rgb(var(--color-text))',
      'stamp-sm': '2px 2px 0 0 rgb(var(--color-text))',
    },
    extend: {
      minHeight: { touch: '44px' },
      minWidth: { touch: '44px' },
      maxWidth: { page: '84rem', prose: '65ch' },
      // Motion tokens (src/styles/tokens.css; mirrored for GSAP in src/motion/tokens.ts)
      transitionDuration: { instant: 'var(--dur-instant)', fast: 'var(--dur-fast)', base: 'var(--dur-base)', slow: 'var(--dur-slow)', print: 'var(--dur-print)' },
      transitionTimingFunction: { out: 'var(--ease-out)', snap: 'var(--ease-snap)', stamp: 'var(--ease-stamp)', 'in-out': 'var(--ease-in-out)' },
      zIndex: { raised: 'var(--z-raised)', sticky: 'var(--z-sticky)', header: 'var(--z-header)', dropdown: 'var(--z-dropdown)', drawer: 'var(--z-drawer)', modal: 'var(--z-modal)', toast: 'var(--z-toast)' },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'slide-in-right': { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
        // A ticket feeding out of the printer slot
        print: { from: { transform: 'translateY(-100%)' }, to: { transform: 'translateY(0)' } },
        // A stamp landing: drops in large and askew, settles at its tilt
        'stamp-in': { '0%': { opacity: '0', transform: 'scale(1.6) rotate(-14deg)' }, '60%': { opacity: '1' }, '100%': { opacity: '1', transform: 'scale(1) rotate(var(--stamp-tilt, -4deg))' } },
        'route-in': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } },
        lamp: { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.35' } },
      },
      animation: {
        shimmer: 'shimmer 1.6s infinite',
        print: 'print var(--dur-print) var(--ease-snap) both',
        'stamp-in': 'stamp-in var(--dur-slow) var(--ease-stamp) both',
        'route-in': 'route-in var(--dur-base) var(--ease-out) both',
        lamp: 'lamp 2.4s var(--ease-in-out) infinite',
      },
    },
  },
  plugins: [forms({ strategy: 'class' }), typography, animate],
} satisfies Config;
