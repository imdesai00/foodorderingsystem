import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, 'tokens.css'), 'utf8');

type Palette = Record<string, [number, number, number]>;

/** Extracts the --color-* declarations of the block that starts at the given selector. */
function block(selector: string): Palette {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`selector not found: ${selector}`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const out: Palette = {};
  for (const m of body.matchAll(/--color-([\w-]+):\s*(\d+) (\d+) (\d+);/g)) out[m[1]!] = [Number(m[2]), Number(m[3]), Number(m[4])];
  return out;
}
const light = block(":root,\n[data-theme='light'] {");
const darkOs = block(":root:not([data-theme='light']) {");
const darkAttr = block("[data-theme='dark'] {");
const paper = block(".scheme-paper,\n[data-theme='dark'] .scheme-invert {");
const paperOs = block(":root:not([data-theme='light']) .scheme-invert {");
const ink = block('.scheme-ink,\n.scheme-invert {');

const lum = ([r, g, b]: [number, number, number]) => {
  const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a: [number, number, number], b: [number, number, number]) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]; return (hi + 0.05) / (lo + 0.05); };

const TEXT_PAIRS: [string, string][] = [
  ['text', 'background'], ['text', 'surface'], ['text', 'surface-raised'],
  ['text-muted', 'background'], ['text-muted', 'surface'], ['text-muted', 'surface-raised'],
  ['primary-foreground', 'primary'], ['primary-foreground', 'primary-hover'], ['secondary-foreground', 'secondary'], ['accent-foreground', 'accent'],
  ['primary', 'background'], ['primary', 'surface'], ['primary', 'surface-raised'], ['secondary', 'background'], ['secondary', 'surface'],
  ['success', 'background'], ['success', 'surface'], ['warning', 'background'], ['warning', 'surface'],
  ['error', 'background'], ['error', 'surface'], ['info', 'background'], ['info', 'surface'],
];
const NON_TEXT_PAIRS: [string, string][] = [['border-strong', 'background'], ['border-strong', 'surface'], ['border-strong', 'surface-raised'], ['focus', 'background'], ['focus', 'surface'], ['focus', 'surface-raised']];

describe.each([['light', light], ['dark', darkAttr]] as const)('%s theme meets WCAG AA', (_name, p) => {
  it.each(TEXT_PAIRS)('text %s on %s >= 4.5:1', (fg, bg) => expect(contrast(p[fg]!, p[bg]!)).toBeGreaterThanOrEqual(4.5));
  it.each(NON_TEXT_PAIRS)('UI component %s against %s >= 3:1', (fg, bg) => expect(contrast(p[fg]!, p[bg]!)).toBeGreaterThanOrEqual(3));
});

describe('token structure', () => {
  const required = ['background', 'surface', 'surface-raised', 'text', 'text-muted', 'border', 'border-strong', 'primary', 'primary-hover', 'primary-foreground', 'secondary', 'secondary-foreground', 'accent', 'accent-foreground', 'success', 'warning', 'error', 'info', 'focus', 'overlay'];
  it('defines every semantic colour in both themes', () => {
    for (const k of required) { expect(light[k], `light ${k}`).toBeDefined(); expect(darkAttr[k], `dark ${k}`).toBeDefined(); }
  });
  it('dark is its own palette, not an inversion or copy of light', () => {
    for (const k of ['background', 'surface', 'text', 'primary']) expect(darkAttr[k]).not.toEqual(light[k]);
    expect(lum(darkAttr.background!)).toBeLessThan(0.05);
    expect(lum(light.background!)).toBeGreaterThan(0.8); // paper, deliberately off-white
  });
  it('the OS-preference dark block and the explicit data-theme block are identical', () => {
    expect(darkOs).toEqual(darkAttr);
  });
  it('.scheme-ink repeats the chalkboard and .scheme-paper repeats the paper palette exactly', () => {
    expect(ink).toEqual(darkAttr);
    expect(paper).toEqual(light);
    expect(paperOs).toEqual(light);
  });
});

describe('index.css structure', () => {
  it('every @import comes before any other rule (browsers silently ignore a late @import, which drops all design tokens)', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(import.meta.dirname, 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const statements = css.split('\n').map((l) => l.trim()).filter(Boolean);
    const firstRule = statements.findIndex((l) => !l.startsWith('@import') && !l.startsWith('@charset') && !l.startsWith('@layer') );
    const lastImport = statements.map((l, i) => (l.startsWith('@import') ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    expect(lastImport).toBeLessThan(firstRule);
  });
});
