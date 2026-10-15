import type { z } from 'zod';

type Issue = z.core.$ZodIssue;

/** Zod's default messages are for developers ("Too small: expected string to have >=1 characters"); people get plain language. */
export function friendlyIssue(issue: Issue, label?: string): string {
  const what = label ?? 'This field';
  const i = issue as Issue & { origin?: string; minimum?: number | bigint; maximum?: number | bigint; format?: string };
  switch (i.code) {
    case 'invalid_type': return `${what} is required.`;
    case 'too_small':
      if (i.origin === 'string') return Number(i.minimum) <= 1 ? `${what} is required.` : `${what} must be at least ${i.minimum} characters.`;
      if (i.origin === 'array') return 'Add at least one item.';
      return `${what} must be at least ${i.minimum}.`;
    case 'too_big':
      if (i.origin === 'string') return `${what} must be at most ${i.maximum} characters.`;
      return `${what} must be at most ${i.maximum}.`;
    case 'invalid_format':
      if (i.format === 'email') return 'Enter a valid email address.';
      if (i.format === 'regex') return `Check ${label ? label.toLowerCase() : 'this value'}.`;
      return `${what} is not valid.`;
    case 'invalid_value': return `Choose one of the options.`;
    default: return issue.message && issue.message.length < 90 && !/expected|received|>=|<=/.test(issue.message) ? issue.message : `${what} is not valid.`;
  }
}

export interface FieldMap { [path: string]: { field: string; label: string } }

/** Converts Zod issues into { fieldKey: message }, using the first message per field. Unmapped paths fall under "_form". */
export function issuesToErrors(issues: readonly Issue[], map: FieldMap): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const path = issue.path.filter((p) => typeof p !== 'number').join('.');
    const target = map[path] ?? map[path.split('.').slice(0, -1).join('.')];
    const key = target?.field ?? '_form';
    out[key] ??= friendlyIssue(issue, target?.label);
  }
  return out;
}

/** Moves keyboard focus to the first control marked invalid, scrolling it into view. Returns whether anything was focused.
 *  `root` may be null: React clears `event.currentTarget` before a deferred call runs, so fall back to the whole page. */
export function focusFirstInvalid(root: ParentNode | null = document): boolean {
  const el = (root ?? document).querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!el) return false;
  el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  el.focus({ preventScroll: true });
  return true;
}

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong' };

/** Length-first estimate (longer beats clever) with a small penalty for common patterns. Advisory only; the server enforces 8-72. */
export function passwordStrength(pw: string): Strength {
  if (pw.length < 8) return { score: 0, label: 'Too short' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (pw.length >= 16) score++;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes >= 3) score++;
  if (/^(.)\1+$/.test(pw) || /^(password|12345678|qwertyui|letmein)/i.test(pw)) score = Math.min(score, 1);
  const s = Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4;
  return { score: s, label: (['Weak', 'Fair', 'Good', 'Strong'] as const)[s - 1]! };
}
