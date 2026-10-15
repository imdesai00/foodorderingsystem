export const ROLES = ['customer', 'staff', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_RANK: Record<Role, number> = { customer: 0, staff: 1, admin: 2 };
export const hasRole = (actual: Role, minimum: Role): boolean => ROLE_RANK[actual] >= ROLE_RANK[minimum];

export const ORDER_STATUSES = ['pending', 'confirmed', 'ready', 'completed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** The ONE status transition table. Cancel is allowed from every non-terminal state. */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['ready', 'cancelled'],
  ready: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};
export const canTransition = (from: OrderStatus, to: OrderStatus): boolean => ORDER_TRANSITIONS[from].includes(to);

export const FULFILLMENT_TYPES = ['pickup', 'delivery'] as const;
export type FulfillmentType = (typeof FULFILLMENT_TYPES)[number];

export const ORDER_SOURCES = ['web', 'agent', 'admin'] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];

export const TAG_KINDS = ['dietary', 'allergen', 'general'] as const;
export type TagKind = (typeof TAG_KINDS)[number];

export const CATERING_STATUSES = ['new', 'contacted', 'quoted', 'booked', 'declined'] as const;
export type CateringStatus = (typeof CATERING_STATUSES)[number];

export const CONTACT_STATUSES = ['new', 'read', 'replied', 'archived'] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const BANNER_TONES = ['info', 'success', 'warning'] as const;
export type BannerTone = (typeof BANNER_TONES)[number];

export const IMAGE_FORMATS = ['avif', 'webp', 'jpeg', 'png'] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export const SINGLETON_IDS = { settings: 'settings', home: 'home' } as const;
