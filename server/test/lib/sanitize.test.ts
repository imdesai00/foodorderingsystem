import { describe, expect, it } from 'vitest';
import { ApiError } from '../../src/lib/ApiError.js';
import { isUniqueViolation, pgErr } from '../../src/lib/pgError.js';
import { redactSecrets } from '../../src/lib/redact.js';
import { requiredText, sanitizeMarkdown, sanitizeText } from '../../src/lib/sanitize.js';

describe('sanitize + redact helpers', () => {
  it('sanitizeText strips tags, decodes entities, trims and caps', () => {
    expect(sanitizeText('  <b>hi</b> & <i>bye</i> ')).toBe('hi & bye');
    expect(sanitizeText('a'.repeat(3000))).toHaveLength(2000);
    expect(sanitizeText(undefined)).toBe('');
    expect(sanitizeText('<img src=x onerror=alert(1)>')).toBe('');
  });
  it('sanitizeMarkdown preserves markdown punctuation', () => {
    expect(sanitizeMarkdown('- a & b\n> q')).toBe('- a & b\n> q');
  });
  it('sanitizeMarkdown removes raw HTML but keeps the markdown around it', () => {
    expect(sanitizeMarkdown('**bold** <img src=x onerror=alert(1)> and <script>x</script>ok\n> quote')).toBe('**bold**  and ok\n> quote');
    expect(sanitizeMarkdown('# H\n<iframe src=//x></iframe>')).toBe('# H');
  });
  it('redactSecrets is deep and does not mutate', () => {
    const src = { a: { password: 'p', list: [{ token: 't', ok: 1 }] } };
    expect(redactSecrets(src)).toEqual({ a: { password: '[REDACTED]', list: [{ token: '[REDACTED]', ok: 1 }] } });
    expect(src.a.password).toBe('p');
  });
  it('redactSecrets covers the secret-looking key names and leaves dates and primitives alone', () => {
    const d = new Date('2026-07-01T00:00:00Z');
    const out = redactSecrets({ passwordHash: 'h', resetToken: 't', apiKey: 'k', api_key: 'k', Authorization: 'Bearer x', cookie: 'c', secret: 's', name: 'n', when: d, n: 1, nil: null }) as Record<string, unknown>;
    expect(out).toEqual({ passwordHash: '[REDACTED]', resetToken: '[REDACTED]', apiKey: '[REDACTED]', api_key: '[REDACTED]', Authorization: '[REDACTED]', cookie: '[REDACTED]', secret: '[REDACTED]', name: 'n', when: d, n: 1, nil: null });
    expect(redactSecrets('plain')).toBe('plain');
    expect(redactSecrets(undefined)).toBeUndefined();
  });
  it('redactSecrets stops at a sane depth instead of recursing forever', () => {
    const loop: Record<string, unknown> = { a: 1 };
    let cur = loop;
    for (let i = 0; i < 20; i++) { const next: Record<string, unknown> = { password: 'p' }; cur.next = next; cur = next; }
    expect(() => redactSecrets(loop)).not.toThrow();
  });
});

describe('requiredText', () => {
  it('returns the cleaned text, or a VALIDATION_ERROR pointing at the field when nothing is left', () => {
    expect(requiredText(' <b>Casey</b> ', 120, 'name')).toBe('Casey');
    expect(requiredText('x'.repeat(200), 120, 'name')).toHaveLength(120);
    try { requiredText('<b></b>', 120, 'address.label'); expect.unreachable(); } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect(e).toMatchObject({ code: 'VALIDATION_ERROR', status: 400, details: [{ path: ['address', 'label'], message: 'must not be empty' }] });
    }
    expect(() => requiredText(undefined, 10, 'x')).toThrow(ApiError);
  });
});

describe('pgErr', () => {
  it('reads the driver error from Drizzle\'s `cause`, or from the error itself', () => {
    const driver = { code: '23505', constraint: 'users_email_key' };
    expect(pgErr(new Error('wrapped', { cause: driver }))).toBe(driver);
    expect(pgErr(driver)).toBe(driver);
    expect(pgErr(undefined)).toEqual({});
    expect(isUniqueViolation({ cause: driver })).toBe(true);
    expect(isUniqueViolation({ cause: driver }, 'users_email_key')).toBe(true);
    expect(isUniqueViolation({ cause: driver }, 'other_key')).toBe(false);
    expect(isUniqueViolation({ code: '23503' })).toBe(false);
    expect(isUniqueViolation(new Error('plain'))).toBe(false);
  });
});
