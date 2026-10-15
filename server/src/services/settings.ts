import { getSettings } from '../models/index.js';
import type { SettingsDoc } from '../models/index.js';
import { ApiError } from '../lib/ApiError.js';

export const getSettingsOrNull = (): Promise<SettingsDoc | null> => getSettings();

/** Settings exist once /setup has run. Anything business-related before that is a 404. */
export async function requireSettings(): Promise<SettingsDoc> {
  const s = await getSettings();
  if (!s) throw ApiError.of('NOT_FOUND', 'The shop has not been set up yet');
  return s;
}
