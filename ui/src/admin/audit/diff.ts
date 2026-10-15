export type DiffKind = 'added' | 'removed' | 'changed' | 'same';
export interface DiffEntry { path: string; kind: DiffKind; before?: unknown; after?: unknown }

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (isPlain(a) && isPlain(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => k in b && deepEqual(a[k], b[k]));
  }
  return false;
}

/** Flattens a value into dotted leaf paths. Empty objects/arrays are leaves so they still show up. */
function leaves(v: unknown, path: string, out: Map<string, unknown>): void {
  if (isPlain(v) && Object.keys(v).length > 0) { for (const k of Object.keys(v)) leaves(v[k], path ? `${path}.${k}` : k, out); return; }
  if (Array.isArray(v) && v.length > 0) { v.forEach((x, i) => leaves(x, `${path}[${i}]`, out)); return; }
  out.set(path || '(value)', v);
}

/**
 * Key-by-key diff of two arbitrary JSON values. Objects and arrays are flattened to paths ("address.city", "items[0].qty");
 * a path missing on one side is added/removed, present on both with different values is changed. Sorted by path.
 */
export function diffValues(before: unknown, after: unknown): DiffEntry[] {
  const a = new Map<string, unknown>();
  const b = new Map<string, unknown>();
  if (before !== undefined) leaves(before, '', a);
  if (after !== undefined) leaves(after, '', b);
  const paths = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  return paths.map((path) => {
    const inA = a.has(path); const inB = b.has(path);
    if (inA && !inB) return { path, kind: 'removed' as const, before: a.get(path) };
    if (!inA && inB) return { path, kind: 'added' as const, after: b.get(path) };
    return deepEqual(a.get(path), b.get(path)) ? { path, kind: 'same' as const, before: a.get(path), after: b.get(path) } : { path, kind: 'changed' as const, before: a.get(path), after: b.get(path) };
  });
}

/** Display text for a leaf. Always a plain string; callers render it as text, never as HTML. */
export function formatLeaf(v: unknown): string {
  if (v === undefined) return '';
  if (v === null) return 'null';
  if (typeof v === 'string') return v === '' ? '(empty text)' : v;
  if (Array.isArray(v) && v.length === 0) return '[] (empty list)';
  if (isPlain(v) && Object.keys(v).length === 0) return '{} (empty)';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

export const KIND_LABEL: Record<DiffKind, string> = { added: 'Added', removed: 'Removed', changed: 'Changed', same: 'Unchanged' };
