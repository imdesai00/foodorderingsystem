import { describe, expect, it } from 'vitest';
import { toWire, MAX_BYTES, MAX_CONTENT, MAX_MESSAGES, type ChatMessage } from '@/assistant/chatLogic';
import { groupHours } from '@/layout/Footer';
import { toMinorUnits } from '@/pages/Catering';

const msg = (i: number, role: 'user' | 'assistant', content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: String(i), role, content, at: '', ...extra });

describe('assistant toWire', () => {
  it('drops failed and blank turns', () => {
    const w = toWire([msg(1, 'user', 'hi'), msg(2, 'assistant', 'boom', { failed: true }), msg(3, 'assistant', '  '), msg(4, 'user', 'again')]);
    expect(w.map((m) => m.content)).toEqual(['hi', 'again']);
  });
  it('trims oldest turns to the API limits and starts on a user turn', () => {
    const many = Array.from({ length: 50 }, (_, i) => msg(i, i % 2 ? 'assistant' : 'user', `m${i}`));
    const w = toWire(many);
    expect(w.length).toBeLessThanOrEqual(MAX_MESSAGES);
    expect(w[0]!.role).toBe('user');
    expect(w.at(-1)!.content).toBe('m49');
  });
  it('caps each message and the total size', () => {
    const big = Array.from({ length: 20 }, (_, i) => msg(i, i % 2 ? 'assistant' : 'user', 'x'.repeat(MAX_CONTENT + 500)));
    const w = toWire(big);
    expect(w.every((m) => m.content.length <= MAX_CONTENT)).toBe(true);
    expect(w.reduce((n, m) => n + m.content.length, 0)).toBeLessThanOrEqual(MAX_BYTES);
  });
});

describe('groupHours', () => {
  const day = (d: number, open = '08:00', close = '20:00', closed = false) => ({ day: d, open, close, closed });
  it('collapses identical consecutive days, Monday first', () => {
    const g = groupHours([0, 1, 2, 3, 4, 5, 6].map((d) => day(d)), 'en-US');
    expect(g).toHaveLength(1);
    expect(g[0]!.days).toBe('Mon – Sun');
  });
  it('splits on different hours and labels closed days', () => {
    const g = groupHours([day(1), day(2), day(3, '', '', true), day(4), day(5), day(6, '10:00', '14:00'), day(0, '', '', true)], 'en-US');
    expect(g.map((x) => x.days)).toEqual(['Mon – Tue', 'Wed', 'Thu – Fri', 'Sat', 'Sun']);
    expect(g[1]!.text).toBe('Closed');
    expect(g[3]!.text).toContain('10:00');
  });
});

describe('toMinorUnits', () => {
  it('converts typed amounts using the currency digits', () => {
    expect(toMinorUnits('12.50', 2)).toBe(1250);
    expect(toMinorUnits('1,200', 2)).toBe(120000);
    expect(toMinorUnits('500', 0)).toBe(500);
    expect(toMinorUnits('19.99', 2)).toBe(1999);
  });
  it('treats blank as unset and junk as NaN', () => {
    expect(toMinorUnits('  ', 2)).toBeUndefined();
    expect(toMinorUnits('abc', 2)).toBeNaN();
    expect(toMinorUnits('-5', 2)).toBeNaN();
  });
});
