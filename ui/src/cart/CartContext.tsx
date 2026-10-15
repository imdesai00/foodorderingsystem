import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { ApiHttpError } from '@/lib/errors';
import type { CartQuote } from '@/lib/types';
import { useToast } from '@/context/ToastContext';
import { useDebounced } from '@/hooks/useDebounced';
import { cartReducer, itemCount, loadCart, saveCart, type CartLine } from './cartReducer';

interface CartValue {
  lines: CartLine[];
  count: number;
  open: boolean;
  setOpen(v: boolean): void;
  /** Adds a dish and shows an "Added to cart" toast with Undo. */
  addDish(dish: { id: string; name: string }, quantity?: number): void;
  addLines(lines: CartLine[]): void;
  setQuantity(dishId: string, quantity: number): void;
  remove(dishId: string): void;
  replace(lines: CartLine[], opts?: { undoable?: boolean }): void;
  clear(): void;
}
const Ctx = createContext<CartValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(cartReducer, undefined, loadCart);
  const [open, setOpen] = useState(false);
  const toast = useToast();

  useEffect(() => { saveCart(state); }, [state]);
  // Keep tabs in sync: another tab changing the cart updates this one.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === 'gl.cart') dispatch({ type: 'replace', lines: loadCart().lines }); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const restore = useCallback((lines: CartLine[]) => dispatch({ type: 'replace', lines }), []);

  const value = useMemo<CartValue>(() => ({
    lines: state.lines, count: itemCount(state), open, setOpen,
    addDish(dish, quantity = 1) {
      const before = state.lines;
      dispatch({ type: 'add', dishId: dish.id, quantity });
      toast.success(`${dish.name} added to cart`, { action: { label: 'Undo', onClick: () => restore(before) } });
    },
    addLines(lines) { for (const l of lines) dispatch({ type: 'add', dishId: l.dishId, quantity: l.quantity }); },
    setQuantity: (dishId, quantity) => dispatch({ type: 'setQuantity', dishId, quantity }),
    remove(dishId) {
      const before = state.lines;
      dispatch({ type: 'remove', dishId });
      toast.info('Removed from cart', { action: { label: 'Undo', onClick: () => restore(before) } });
    },
    replace(lines, opts) {
      const before = state.lines;
      dispatch({ type: 'replace', lines });
      if (opts?.undoable) toast.info('Cart updated', { action: { label: 'Undo', onClick: () => restore(before) } });
    },
    clear: () => dispatch({ type: 'clear' }),
  }), [state, open, toast, restore]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCart must be used inside CartProvider');
  return v;
}

export interface QuoteState { quote: CartQuote | null; loading: boolean; error: ApiHttpError | null; refresh(): void }

interface Settled { key: string; quote: CartQuote | null; error: ApiHttpError | null }

/**
 * Prices come ONLY from POST /api/cart/quote. Re-runs on cart/fulfillment/postal-code changes (debounced) and whenever
 * `trigger` changes (drawer opened, checkout step entered). Out-of-order responses are discarded.
 */
export function useQuote(lines: CartLine[], opts: { fulfillment: 'pickup' | 'delivery'; postalCode?: string; enabled?: boolean; trigger?: unknown }): QuoteState {
  const { fulfillment, postalCode, enabled = true, trigger } = opts;
  const [nonce, setNonce] = useState(0);
  const input = JSON.stringify([lines, fulfillment, postalCode]);
  const debounced = useDebounced(input, 250);
  const key = JSON.stringify([debounced, trigger, nonce]);
  const active = enabled && lines.length > 0;
  const [settled, setSettled] = useState<Settled>({ key: '', quote: null, error: null });

  useEffect(() => {
    if (!active) return;
    const ctrl = new AbortController();
    const [ls, f, pc] = JSON.parse(debounced) as [CartLine[], 'pickup' | 'delivery', string | undefined];
    api.post<CartQuote>('/api/cart/quote', { items: ls, fulfillment: f, ...(f === 'delivery' && pc ? { postalCode: pc } : {}) }, { signal: ctrl.signal }).then(
      (quote) => { if (!ctrl.signal.aborted) setSettled({ key, quote, error: null }); },
      (error: unknown) => {
        if (ctrl.signal.aborted || (error as Error).name === 'AbortError') return;
        const e = error instanceof ApiHttpError ? error : new ApiHttpError(0, 'UNKNOWN');
        setSettled((s) => ({ key, quote: e.code === 'ORDER_OUT_OF_DELIVERY_ZONE' ? null : s.quote, error: e }));
      },
    );
    return () => ctrl.abort();
  }, [active, debounced, key]);

  const current = settled.key === key;
  if (!active) return { quote: null, loading: false, error: null, refresh: () => setNonce((n) => n + 1) };
  return { quote: settled.quote, loading: !current, error: current ? settled.error : null, refresh: () => setNonce((n) => n + 1) };
}
