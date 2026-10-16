import { LIMITS } from '@gl/shared';

/** The cart stores dish ids and quantities only. Prices never live on the client: they always come from POST /api/cart/quote. */
export interface CartLine { dishId: string; quantity: number }
export interface CartState { lines: CartLine[] }

export type CartAction =
  | { type: 'add'; dishId: string; quantity?: number }
  | { type: 'setQuantity'; dishId: string; quantity: number }
  | { type: 'remove'; dishId: string }
  | { type: 'clear' }
  | { type: 'replace'; lines: CartLine[] };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_QTY = LIMITS.maxLineQuantity;
export const emptyCart: CartState = { lines: [] };

const clamp = (n: number) => Math.min(MAX_QTY, Math.max(1, Math.trunc(n)));

/** Drops anything that is not a valid line, merges duplicates, and caps sizes. Used for storage, quotes and "restore". */
export function sanitizeLines(input: unknown): CartLine[] {
  if (!Array.isArray(input)) return [];
  const merged = new Map<string, number>();
  for (const l of input) {
    if (!l || typeof l !== 'object') continue;
    const { dishId, quantity } = l as Record<string, unknown>;
    if (typeof dishId !== 'string' || !ID.test(dishId) || typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity < 1) continue;
    merged.set(dishId, clamp((merged.get(dishId) ?? 0) + quantity));
  }
  return [...merged].slice(0, LIMITS.maxOrderLines).map(([dishId, quantity]) => ({ dishId, quantity }));
}

export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add': {
      if (!ID.test(action.dishId)) return state;
      const add = clamp(action.quantity ?? 1);
      const existing = state.lines.find((l) => l.dishId === action.dishId);
      if (existing) return { lines: state.lines.map((l) => (l.dishId === action.dishId ? { ...l, quantity: clamp(l.quantity + add) } : l)) };
      if (state.lines.length >= LIMITS.maxOrderLines) return state;
      return { lines: [...state.lines, { dishId: action.dishId, quantity: add }] };
    }
    case 'setQuantity':
      if (action.quantity < 1) return { lines: state.lines.filter((l) => l.dishId !== action.dishId) };
      return { lines: state.lines.map((l) => (l.dishId === action.dishId ? { ...l, quantity: clamp(action.quantity) } : l)) };
    case 'remove':
      return { lines: state.lines.filter((l) => l.dishId !== action.dishId) };
    case 'clear':
      return emptyCart;
    case 'replace':
      return { lines: sanitizeLines(action.lines) };
  }
}

export const itemCount = (s: CartState): number => s.lines.reduce((n, l) => n + l.quantity, 0);

export const STORAGE_KEY = 'gl.cart';

export function loadCart(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): CartState {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return raw ? { lines: sanitizeLines((JSON.parse(raw) as { lines?: unknown }).lines) } : emptyCart;
  } catch {
    return emptyCart;
  }
}
export function saveCart(state: CartState, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try { storage?.setItem(STORAGE_KEY, JSON.stringify({ lines: state.lines })); } catch { /* storage blocked or full: cart still works in memory */ }
}
function safeStorage(): Storage | undefined {
  try { return window.localStorage; } catch { return undefined; }
}
