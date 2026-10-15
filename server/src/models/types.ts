import type { Types } from 'mongoose';
import type {
  BannerTone, CateringStatus, ContactStatus, FulfillmentType, ImageFormat, OrderSource, OrderStatus, Role, TagKind,
} from '@gl/shared';

type Id = Types.ObjectId;
/** Added by Mongoose `timestamps: true` on every collection. */
export interface Stamped { createdAt: Date; updatedAt: Date }

export interface SavedAddress { _id: Id; label: string; line1: string; line2?: string; city: string; postalCode: string; notes?: string }
export interface UserAttrs extends Stamped {
  email: string; name: string; phone?: string; passwordHash: string; role: Role; isActive: boolean; isVip: boolean; emailVerified: boolean;
  emailVerificationTokenHash?: string; emailVerificationTokenExpiresAt?: Date; passwordResetTokenHash?: string; passwordResetTokenExpiresAt?: Date;
  tokenVersion: number; savedAddresses: SavedAddress[]; notificationsSeenAt?: Date; lastLoginAt?: Date;
}
export interface CategoryAttrs extends Stamped { name: string; slug: string; description?: string; sortOrder: number; isActive: boolean; deletedAt: Date | null }
export interface TagAttrs extends Stamped { name: string; slug: string; kind: TagKind }
export interface MediaVariant { format: ImageFormat; width: number; url: string }
export interface MediaAttrs extends Stamped {
  storageKey: string; url: string; mimeType: string; sizeBytes: number; width: number; height: number; blurDataUrl: string; alt: string;
  variants: MediaVariant[]; uploadedBy: Id;
}
export interface MenuItemAttrs extends Stamped {
  slug: string; name: string; description: string; priceCents: number; compareAtPriceCents?: number; categoryId: Id; tagIds: Id[]; allergenIds: Id[];
  ingredients: string[]; imageIds: Id[]; badge?: string; servesMin?: number; servesMax?: number; available: boolean; featured: boolean;
  sortOrder: number; orderCount: number; deletedAt: Date | null;
}
export interface OrderLine { dishId: Id; name: string; quantity: number; unitPriceCents: number; lineTotalCents: number }
export interface StatusEntry { status: OrderStatus; at: Date; byUserId?: Id; note?: string }
export interface OrderAttrs extends Stamped {
  orderNumber: string; userId?: Id; guestAccessTokenHash?: string; customerName: string; customerEmail: string; customerPhone: string;
  fulfillment: FulfillmentType; pickupSlot?: { date: string; start: string; end: string };
  deliveryAddress?: { line1: string; line2?: string; city: string; postalCode: string }; deliveryZoneName?: string; addressNotes: string;
  items: OrderLine[]; subtotalCents: number; deliveryFeeCents: number; taxCents: number; totalCents: number;
  taxRateBps: number; taxDeliveryFee: boolean; currency: string; status: OrderStatus; statusHistory: StatusEntry[];
  cancelReason?: string; internalNotes: string; source: OrderSource; idempotencyKey?: string; idempotencyRequestHash?: string;
}
export interface Reply { _id: Id; body: string; sentAt: Date; byUserId: Id }
export interface CateringAttrs extends Stamped {
  name: string; phone: string; email: string; eventDate: Date; eventType?: string; guests: number; budgetCents?: number; preferences: string;
  message: string; status: CateringStatus; quotedAmountCents?: number; adminNotes: string; replies: Reply[];
}
export interface ContactAttrs extends Stamped { name: string; email: string; phone?: string; message: string; status: ContactStatus; readAt?: Date; replies: Reply[] }
export interface SettingsAttrs extends Stamped {
  _id: string; businessName: string; logoMediaId?: Id; currency: string; locale: string; timezone: string; phone: string; email: string; address: string;
  socialLinks: { platform: string; url: string }[];
  weeklyHours: { day: number; open: string; close: string; closed: boolean }[];
  closures: { date: string; reason?: string }[];
  deliveryZones: { name: string; postalCodes: string[]; feeCents: number; minOrderCents: number }[];
  pickupMinOrderCents: number; taxRateBps: number; taxDeliveryFee: boolean;
  pickupSlots: { slotLengthMinutes: number; leadTimeMinutes: number; daysAhead: number; capacityPerSlot: number };
  ordersOpen: boolean; closedMessage: string; announcementBanner: { text: string; active: boolean; tone: BannerTone };
  seo: { defaultTitle: string; defaultDescription: string; ogImageMediaId?: Id };
}
export interface Cta { label: string; href: string }
export interface HomeContentAttrs extends Stamped {
  _id: string;
  hero: { eyebrow: string; headline: string; subheadline: string; imageMediaId?: Id; primaryCta?: Cta; secondaryCta?: Cta };
  trustItems: { icon: string; label: string }[];
  howItWorks: { icon: string; title: string; body: string }[];
  whyUs: { icon: string; title: string; body: string }[];
  cateringBanner: { active: boolean; title: string; body: string; imageMediaId?: Id };
  finalCta: { title: string; body: string };
}
export interface TestimonialAttrs extends Stamped { quote: string; authorName: string; authorDetail?: string; rating?: number; avatarMediaId?: Id; published: boolean; sortOrder: number }
export interface FaqAttrs extends Stamped { question: string; answer: string; published: boolean; sortOrder: number }
export interface ServiceAttrs extends Stamped { title: string; slug: string; summary: string; body: string; imageMediaId?: Id; published: boolean; sortOrder: number }
export interface AuditAttrs {
  actorId: Id; actorEmail: string; action: string; entityType: string; entityId: string; summary: string;
  changes: { before?: unknown; after?: unknown }; ip?: string; requestId?: string; createdAt: Date;
}
export interface SlotUsageAttrs extends Stamped { date: string; start: string; count: number }
export interface IdempotencyLockAttrs { _id: string; requestHash: string; createdAt: Date }
