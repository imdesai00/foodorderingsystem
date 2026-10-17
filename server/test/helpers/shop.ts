import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { db } from '../../src/db/client.js';
import { users } from '../../src/db/schema.js';
import { Client, SETUP_TOKEN, type Harness } from './app.js';

export const PASSWORD = 'correct-horse-battery';
let seq = 0;
export const uniqueEmail = (p = 'user') => `${p}${++seq}@example.test`;

export interface Shop { admin: Client; adminEmail: string }

/** Runs the real setup wizard, then configures an open shop that is open all week 08:00-22:00 with one delivery zone. */
export async function openShop(h: Harness, over: Record<string, unknown> = {}): Promise<Shop> {
  const admin = h.client();
  const adminEmail = uniqueEmail('admin');
  const r = await admin.post('/api/setup', {
    setupToken: SETUP_TOKEN,
    admin: { name: 'Owner', email: adminEmail, password: PASSWORD },
    business: { businessName: 'Test Kitchen', currency: 'USD', timezone: 'America/New_York', email: 'owner@kitchen.test', phone: '+15550100' },
  });
  if (r.status !== 201) throw new Error(`setup failed: ${r.status} ${JSON.stringify(r.body)}`);
  const patch = await admin.patch('/api/admin/settings', {
    weeklyHours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '08:00', close: '22:00', closed: false })),
    pickupSlots: { slotLengthMinutes: 30, leadTimeMinutes: 60, daysAhead: 7, capacityPerSlot: 3 },
    taxRateBps: 825, pickupMinOrderCents: 1000, ordersOpen: true,
    deliveryZones: [{ name: 'Near', postalCodes: ['10001', '10002'], feeCents: 300, minOrderCents: 2000 }],
    ...over,
  });
  if (patch.status !== 200) throw new Error(`settings failed: ${patch.status} ${JSON.stringify(patch.body)}`);
  return { admin, adminEmail };
}

/** Creates a user directly in the database (bypassing the API) and returns a client logged in as them. */
export async function loginAs(h: Harness, role: 'customer' | 'staff' | 'admin', over: Record<string, unknown> = {}): Promise<{ client: Client; email: string; id: string }> {
  const email = uniqueEmail(role);
  const [u] = await db.insert(users).values({ name: `${role} person`, email, role, emailVerified: true, passwordHash: await bcrypt.hash(PASSWORD, 4), ...over }).returning();
  const client = h.client();
  const r = await client.post('/api/auth/login', { email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`login failed: ${r.status} ${JSON.stringify(r.body)}`);
  return { client, email, id: u!.id };
}

export interface Dish { id: string; slug: string; priceCents: number; name: string }

export async function seedMenu(admin: Client): Promise<{ categoryId: string; dal: Dish; rice: Dish; naan: Dish }> {
  const cat = await admin.post('/api/admin/categories', { name: 'Mains' });
  const categoryId = cat.body.data.id as string;
  const mk = async (name: string, priceCents: number, extra: object = {}): Promise<Dish> => {
    const r = await admin.post('/api/admin/menu', { name, priceCents, categoryId, ...extra });
    if (r.status !== 201) throw new Error(`dish failed: ${r.status} ${JSON.stringify(r.body)}`);
    return { id: r.body.data.id, slug: r.body.data.slug, priceCents, name };
  };
  return { categoryId, dal: await mk('Dal Tadka', 900), rice: await mk('Jeera Rice', 333), naan: await mk('Garlic Naan', 450) };
}

/** A well-formed id that matches no row. */
export const orphanId = () => randomUUID();
