/** Returns a copy of `list` with the item at `from` moved to `to` (clamped). Out-of-range `from` returns the list unchanged. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const target = Math.max(0, Math.min(out.length - 1, to));
  if (target === from) return out;
  const [item] = out.splice(from, 1);
  out.splice(target, 0, item as T);
  return out;
}

export const idsOf = <T extends { id: string }>(list: readonly T[]): string[] => list.map((x) => x.id);

/** Order of the ids differs from the items' current order. */
export const orderChanged = (before: readonly { id: string }[], after: readonly { id: string }[]): boolean =>
  before.length !== after.length || before.some((x, i) => x.id !== after[i]?.id);
