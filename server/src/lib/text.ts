export const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function slugify(input: string): string {
  const s = input.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
  return s || 'item';
}

/** Finds a free slug: base, base-2, base-3 ... `taken` answers whether a candidate is already used. */
export async function uniqueSlug(base: string, taken: (slug: string) => Promise<boolean>): Promise<string> {
  let candidate = base;
  for (let i = 2; await taken(candidate); i++) candidate = `${base}-${i}`;
  return candidate;
}

/** CSV cell: neutralises spreadsheet formula injection (= + - @ and leading tab/CR), then quotes. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
