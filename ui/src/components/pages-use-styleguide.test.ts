import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(__dirname, '..');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const imported = (code: string): string[] => [...code.matchAll(/import\s*\{([^}]+)\}\s*from\s*'@\/components\/ui'/g)].flatMap((m) => m[1]!.split(',').map((s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!).filter(Boolean));

describe('design system discipline', () => {
  const styleguide = new Set(imported(readFileSync(join(src, 'pages/Styleguide.tsx'), 'utf8')));
  const files = [...walk(join(src, 'pages')), ...walk(join(src, 'admin'))].filter((f) => f.endsWith('.tsx') && !f.endsWith('Styleguide.tsx') && !f.endsWith('.test.tsx'));

  it('has pages to check', () => expect(files.length).toBeGreaterThan(10));

  it('every shared component a page uses is demonstrated in the styleguide', () => {
    const missing: string[] = [];
    for (const f of files) for (const name of imported(readFileSync(f, 'utf8'))) {
      if (/Icon$/.test(name) || /(Props|Tone|Variant|Size|Entry|Item|State|Column)$/.test(name)) continue; // icons and exported types
      if (!styleguide.has(name)) missing.push(`${f.replace(src, '')}: ${name}`);
    }
    expect(missing).toEqual([]);
  });

  it('pages use no raw hex colours or arbitrary pixel sizes', () => {
    const bad = files.filter((f) => /#[0-9a-fA-F]{6}\b|\[\d+px\]/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
