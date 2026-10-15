/** Minimal structured logger. Silent under test unless LOG_LEVEL is set, so test output stays readable. */
const enabled = () => process.env.NODE_ENV !== 'test' || process.env.LOG_LEVEL === 'debug';
const line = (level: string, msg: string, extra?: unknown) => {
  if (!enabled()) return;
  const out = JSON.stringify({ level, time: new Date().toISOString(), msg, ...(extra && typeof extra === 'object' ? extra : extra === undefined ? {} : { extra }) });
  (level === 'error' ? console.error : console.log)(out);
};
export const logger = {
  info: (msg: string, extra?: unknown) => line('info', msg, extra),
  warn: (msg: string, extra?: unknown) => line('warn', msg, extra),
  error: (msg: string, extra?: unknown) => line('error', msg, extra),
};
