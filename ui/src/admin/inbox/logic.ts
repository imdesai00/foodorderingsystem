import { CONTACT_STATUSES } from '@gl/shared';
import type { BadgeTone } from '@/components/ui';
import type { Dto } from '@/lib/types';

export type ContactMessage = Dto<'ContactAdminDto'>;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const CONTACT_LABEL: Record<ContactStatus, string> = { new: 'Unread', read: 'Read', replied: 'Replied', archived: 'Archived' };
export const CONTACT_TONE: Record<ContactStatus, BadgeTone> = { new: 'primary', read: 'neutral', replied: 'success', archived: 'neutral' };
export const isContactStatus = (v: string): v is ContactStatus => (CONTACT_STATUSES as readonly string[]).includes(v);
export const FILTERS = [{ value: '', label: 'All' }, { value: 'new', label: 'Unread' }, { value: 'read', label: 'Read' }, { value: 'replied', label: 'Replied' }, { value: 'archived', label: 'Archived' }];

/** First line(s) of a message for the list, collapsed to one line. */
export function snippet(message: string, max = 90): string {
  const one = message.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}
