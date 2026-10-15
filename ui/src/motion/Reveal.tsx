import { useEffect, useRef, type ElementType, type HTMLAttributes } from 'react';

const reduced = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Staggered scroll reveal for the direct children of the wrapper, powered by GSAP (loaded on demand so it never blocks first paint).
 * Does nothing under prefers-reduced-motion: content is simply visible.
 */
export function Reveal({ as, stagger = 0.08, y = 24, children, ...rest }: HTMLAttributes<HTMLElement> & { as?: ElementType; stagger?: number; y?: number }) {
  const ref = useRef<HTMLElement>(null);
  const Tag = as ?? 'div';
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || typeof IntersectionObserver === 'undefined') return;
    let killed = false;
    let ctx: { revert(): void } | undefined;
    void import('gsap').then(({ gsap }) => import('gsap/ScrollTrigger').then(({ ScrollTrigger }) => {
      if (killed) return;
      gsap.registerPlugin(ScrollTrigger);
      ctx = gsap.context(() => {
        gsap.from(el.children, { opacity: 0, y, duration: 0.7, ease: 'power3.out', stagger, clearProps: 'opacity,transform', scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
      }, el);
    }));
    return () => { killed = true; ctx?.revert(); };
  }, [stagger, y]);
  return <Tag ref={ref} {...rest}>{children}</Tag>;
}
