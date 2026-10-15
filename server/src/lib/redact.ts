const SECRET_KEY = /(password|passwd|secret|token|hash|authorization|cookie|api[-_]?key)/i;

/** Deep-copies a plain value, replacing the value of any secret-looking key. Used by AuditLog. */
export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => redactSecrets(v, depth + 1));
  const src = typeof (value as { toObject?: unknown }).toObject === 'function' ? (value as { toObject(): object }).toObject() : value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src as Record<string, unknown>)) out[k] = SECRET_KEY.test(k) ? '[REDACTED]' : redactSecrets(v, depth + 1);
  return out;
}
