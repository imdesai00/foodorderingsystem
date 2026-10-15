import { isCode, messageFor } from '@/lib/errors';

/** Friendly copy, but for conflicts (in use / duplicate) the server's own sentence says exactly what is blocking, so show it. */
export function conflictText(err: unknown): string {
  if (isCode(err, 'CONFLICT', 'CATEGORY_IN_USE', 'MEDIA_IN_USE') && err.message && err.message !== err.code) return err.message;
  return messageFor(err);
}
