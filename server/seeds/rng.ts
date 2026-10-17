/** Small deterministic PRNG helpers: the same seed key always produces the same artwork and the same demo orders. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const int = (r: Rng, min: number, max: number): number => min + Math.floor(r() * (max - min + 1));
export const pick = <T>(r: Rng, a: readonly T[]): T => a[Math.floor(r() * a.length)]!;

export function weighted<T>(r: Rng, items: readonly T[], weight: (t: T) => number): T {
  const ws = items.map(weight);
  let x = r() * ws.reduce((s, w) => s + w, 0);
  for (const [i, w] of ws.entries()) { x -= w; if (x < 0) return items[i]!; }
  return items[items.length - 1]!;
}
