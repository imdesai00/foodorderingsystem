/** Motion tokens for GSAP, mirroring the CSS custom properties in src/styles/tokens.css (seconds, GSAP's unit). */
export const DUR = { instant: 0.09, fast: 0.14, base: 0.22, slow: 0.36, print: 0.52 } as const;
/** GSAP equivalents of --ease-out / --ease-snap / --ease-stamp. */
export const EASE = { out: 'expo.out', snap: 'power4.out', stamp: 'back.out(1.8)', inOut: 'power2.inOut' } as const;
export const STAGGER = 0.045;

export const prefersReducedMotion = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
