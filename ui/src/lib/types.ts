import type { z } from 'zod';
import type { dto } from '@gl/shared';

/** Response/DTO types for any dto key, e.g. `Dto<'OrderAdminDto'>`. */
export type Dto<K extends keyof typeof dto> = Out<K>;
type Out<K extends keyof typeof dto> = (typeof dto)[K] extends z.ZodType ? z.infer<(typeof dto)[K]> : never;

export type PublicSettings = Out<'PublicSettingsDto'>;
export type HomeContent = Out<'HomeContentDto'>;
export type MenuItem = Out<'MenuItemDto'>;
export type Category = Out<'CategoryDto'>;
export type Tag = Out<'TagDto'>;
export type MediaRef = Out<'MediaRef'>;
export type Testimonial = Out<'TestimonialDto'>;
export type Faq = Out<'FaqDto'>;
export type ServiceSummary = Out<'ServiceSummaryDto'>;
export type Service = Out<'ServiceDto'>;
export type User = Out<'UserDto'>;
export type Address = Out<'AddressDto'>;
export type Slot = Out<'SlotDto'>;
export type Slots = Out<'SlotsDto'>;
export type DeliveryCheck = Out<'DeliveryCheckDto'>;
export type CartQuote = Out<'CartQuoteDto'>;
export type QuoteLine = Out<'QuoteLineDto'>;
export type Order = Out<'OrderDto'>;
export type OrderCreated = Out<'OrderCreatedDto'>;
export type Reorder = Out<'ReorderDto'>;
export type ChatReply = Out<'ChatDto'>;
export type CartDraft = Out<'CartDraftDto'>;

export interface Page<T> { items: T[]; page: number; limit: number; total: number; totalPages: number }
