import { describe, expect, it } from 'vitest';
import { isContactStatus, snippet } from './logic';

describe('inbox logic', () => {
  it('collapses whitespace and truncates snippets', () => {
    expect(snippet('Hello\n\n  there')).toBe('Hello there');
    expect(snippet('x'.repeat(200), 10)).toHaveLength(10);
    expect(snippet('x'.repeat(200), 10).endsWith('…')).toBe(true);
  });
  it('recognises statuses', () => {
    expect(isContactStatus('new')).toBe(true);
    expect(isContactStatus('booked')).toBe(false);
  });
});
