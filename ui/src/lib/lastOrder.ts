/** Remembers just-placed orders for this tab so the confirmation page can load them (guests need the tracking token, which is shown once). */
export interface PlacedOrder { orderNumber: string; id: string; token?: string; at: string }
const KEY = 'gl.placed';

export function rememberOrder(o: Omit<PlacedOrder, 'at'>): void {
  try {
    const all = readAll().filter((x) => x.orderNumber !== o.orderNumber);
    sessionStorage.setItem(KEY, JSON.stringify([{ ...o, at: new Date().toISOString() }, ...all].slice(0, 5)));
  } catch { /* storage blocked: the confirmation page falls back to router state */ }
}
function readAll(): PlacedOrder[] { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as PlacedOrder[]; } catch { return []; } }
export const recallOrder = (orderNumber: string): PlacedOrder | undefined => readAll().find((o) => o.orderNumber === orderNumber);
