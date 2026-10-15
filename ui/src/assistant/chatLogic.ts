import type { CartDraft } from '@/lib/types';

export interface ChatMessage { id: string; role: 'user' | 'assistant'; content: string; at: string; cartDraft?: CartDraft | null; failed?: boolean }
export interface WireMessage { role: 'user' | 'assistant'; content: string }

export const MAX_MESSAGES = 30;
export const MAX_CONTENT = 4000;
export const MAX_BYTES = 40_000;
const bytes = (s: string) => new TextEncoder().encode(s).length;

/** The API rejects >30 messages, >4000 chars per message, or >40 KB in total, so trim the OLDEST turns to fit before sending. */
export function toWire(history: readonly ChatMessage[]): WireMessage[] {
  let wire = history.filter((m) => !m.failed && m.content.trim()).map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CONTENT) }));
  wire = wire.slice(-MAX_MESSAGES);
  while (wire.length > 1 && wire.reduce((n, m) => n + bytes(m.content), 0) > MAX_BYTES) wire = wire.slice(1);
  // a conversation must start with a user turn
  while (wire.length > 1 && wire[0]!.role !== 'user') wire = wire.slice(1);
  return wire;
}
