import { and, eq, isNull } from 'drizzle-orm';
import {
  addDays, computeTotals, generateSlots, req, toMinutes, fromMinutes, weekdayOf, zonedInstant, zonedParts, type OrderStatus,
} from '@gl/shared';
import type { AppContext } from '../src/context.js';
import { db } from '../src/db/client.js';
import { cateringRequests, contactMessages, menuItems, orders } from '../src/db/schema.js';
import type { AuthUser } from '../src/db/types.js';
import { createOrder, changeStatus } from '../src/services/orders.js';
import { replyTo, submitCatering, submitContact, updateCatering, updateContact } from '../src/services/inquiries.js';
import { requireSettings } from '../src/services/settings.js';
import { rulesOf } from '../src/services/slots.js';
import { hash32, int, mulberry32, pick, weighted } from './rng.js';

const MIN = 60_000;
const PEOPLE = [
  'Priya Natarajan', 'Marcus Whitfield', 'Elena Kowalczyk', 'Daniel Okafor', 'Hannah Lindqvist', 'Tomas Rivera', 'Aisha Rahman', 'Jonah Feldman',
  'Mei-Ling Chen', 'Carlos Mendoza', 'Sofia Bianchi', 'Kwame Asante', 'Rebecca Sloan', 'Nikhil Varma', 'Grace O\'Malley', 'Viktor Horvat',
].map((name, i) => ({ name, email: `${name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@example.test`, phone: `+1 718 555 01${String(10 + i * 3).padStart(2, '0')}` }));
const STREETS = ['Bedford Avenue', 'Kent Avenue', 'Metropolitan Avenue', 'Graham Avenue', 'Bushwick Avenue', 'Myrtle Avenue', 'Lafayette Avenue', 'Nassau Avenue', 'Driggs Avenue', 'Humboldt Street'];
const DELIVERY_NOTES = ['Ring the bell for 2R', 'Leave with the front desk', 'Please text on arrival', 'Buzzer is broken, call when outside', 'Gate code 4417'];
const CANCEL_REASONS = ['Customer changed plans', 'Duplicate order', 'Customer called to cancel', 'Ordered the wrong day', 'Could not reach customer to confirm'];
/** Live (still open) orders cycle through these. */
const LIVE_STATUSES: OrderStatus[] = ['pending', 'pending', 'confirmed', 'pending', 'ready', 'confirmed'];

interface Plan { created: Date; fulfillment: 'pickup' | 'delivery'; slot?: { date: string; start: string; startAt: Date }; final: OrderStatus; live: boolean; index: number }

export interface DemoOrdersInput { ctx: AppContext; count: number; admin: AuthUser; staff?: AuthUser; customer?: AuthUser; log: (line: string) => void }
export interface DemoOrdersResult { orders: number; byStatus: Record<string, number>; catering: number; contact: number }

const at = (ctx: AppContext, when: Date): AppContext => ({ ...ctx, now: () => new Date(when) });
const later = (d: Date, minutes: number): Date => new Date(d.getTime() + minutes * MIN);

/**
 * Realistic order history over the last 30 days, created through the SAME service functions the storefront and admin use
 * (createOrder prices with priceCart/computeTotals, reserves slot_usage, writes status history; changeStatus releases slots
 * on cancel and bumps menu_items.order_count on completion). Only `created_at` is rewritten afterwards, because the clock the
 * services see is the plan's timestamp. Fully deterministic apart from "today".
 */
export async function seedDemoOrders({ ctx, count, admin, staff, customer, log }: DemoOrdersInput): Promise<DemoOrdersResult> {
  const settings = await requireSettings();
  const rules = rulesOf(settings);
  const tz = settings.timezone;
  const now = ctx.now();
  const today = zonedParts(now, tz).date;
  const rng = mulberry32(hash32('demo-orders'));
  const dishes = await db.select({ id: menuItems.id, name: menuItems.name, priceCents: menuItems.priceCents, featured: menuItems.featured, servesMax: menuItems.servesMax })
    .from(menuItems).where(and(isNull(menuItems.deletedAt), eq(menuItems.available, true)));
  if (!dishes.length) throw new Error('No available dishes to order; seed the menu first');
  const hoursOf = (date: string) => rules.weeklyHours.find((h) => h.day === weekdayOf(date) && !h.closed);
  const isOpen = (date: string) => !!hoursOf(date) && !rules.closures.some((c) => c.date === date);
  const len = rules.pickupSlots.slotLengthMinutes;
  const lead = rules.pickupSlots.leadTimeMinutes;
  const used = new Map<string, number>();
  const take = (date: string, start: string): boolean => {
    const k = `${date} ${start}`;
    if ((used.get(k) ?? 0) >= rules.pickupSlots.capacityPerSlot - 1) return false; // keep one place free so the demo never looks sold out
    used.set(k, (used.get(k) ?? 0) + 1);
    return true;
  };

  // ---- plan ----
  const liveCount = Math.min(8, Math.max(1, Math.round(count * 0.07)), count);
  const historicDates = Array.from({ length: 29 }, (_, k) => addDays(today, -(k + 1))).filter(isOpen);
  const dayWeight = (d: string) => (weekdayOf(d) === 5 || weekdayOf(d) === 6 ? 1.7 : 1) * (0.8 + hash32(d) % 5 / 10);
  const plans: Plan[] = [];

  const peak = (m: number) => Math.exp(-(((m - 750) / 100) ** 2)) + Math.exp(-(((m - 1110) / 110) ** 2)) + 0.12; // lunch and dinner rushes
  const pickSlot = (date: string, tries = 12) => {
    const h = hoursOf(date)!;
    const grid: number[] = [];
    for (let s = toMinutes(h.open); s + len <= toMinutes(h.close); s += len) grid.push(s);
    for (let i = 0; i < tries; i++) {
      const s = weighted(rng, grid, peak);
      if (take(date, fromMinutes(s))) return { date, start: fromMinutes(s), startAt: zonedInstant(date, s, tz) };
    }
    return undefined;
  };

  for (let i = 0; i < count - liveCount; i++) {
    const date = weighted(rng, historicDates, dayWeight);
    const slot = rng() < 0.72 ? pickSlot(date) : undefined;
    const final: OrderStatus = rng() < 0.87 ? 'completed' : 'cancelled';
    if (slot) plans.push({ created: later(slot.startAt, -(lead + 60 + Math.floor(rng() * rng() * 600))), fulfillment: 'pickup', slot, final, live: false, index: 0 });
    else {
      const h = hoursOf(date)!;
      plans.push({ created: zonedInstant(date, int(rng, toMinutes(h.open), toMinutes(h.close) - 60), tz), fulfillment: 'delivery', final, live: false, index: 0 });
    }
  }
  for (let i = 0; i < liveCount; i++) {
    const created = later(now, -int(rng, 5, 60));
    let slot: Plan['slot'];
    if (rng() < 0.75) {
      for (let off = 0; off <= 3 && !slot; off++) {
        const open = generateSlots(rules, addDays(today, off), created).filter((s) => take(s.date, s.start));
        const s = open.length ? pick(rng, open.slice(0, 16)) : undefined;
        if (s) slot = { date: s.date, start: s.start, startAt: zonedInstant(s.date, toMinutes(s.start), tz) };
      }
    }
    plans.push({ created, fulfillment: slot ? 'pickup' : 'delivery', slot, final: LIVE_STATUSES[i % LIVE_STATUSES.length]!, live: true, index: 0 });
  }
  plans.sort((a, b) => a.created.getTime() - b.created.getTime());
  plans.forEach((p, i) => { p.index = i; });

  // ---- order lines ----
  const pickLines = (minCents: number) => {
    const chosen = new Map<string, number>();
    let subtotal = 0;
    const want = weighted(rng, [1, 2, 3, 4], (n) => [0, 35, 35, 20, 10][n]!);
    while (chosen.size < want || subtotal < minCents) {
      const d = weighted(rng, dishes, (x) => (x.featured ? 3 : 1));
      if (chosen.has(d.id)) { if (chosen.size >= dishes.length) break; continue; }
      const quantity = (d.servesMax ?? 1) >= 4 ? 1 : weighted(rng, [1, 2, 3], (n) => [0, 70, 25, 5][n]!);
      chosen.set(d.id, quantity);
      subtotal += d.priceCents * quantity;
    }
    return [...chosen].map(([dishId, quantity]) => ({ dishId, quantity }));
  };
  const zones = settings.deliveryZones;

  const result: DemoOrdersResult = { orders: 0, byStatus: {}, catering: 0, contact: 0 };
  const actor = staff ?? admin;
  for (const plan of plans) {
    const viaCustomer = !!customer && plan.index % 8 === 3;
    const viaAdmin = !viaCustomer && plan.index % 11 === 5;
    const person = viaCustomer ? { name: customer.name, email: customer.email, phone: customer.phone ?? '+1 718 555 0100' } : pick(rng, PEOPLE);
    const zone = plan.fulfillment === 'delivery' ? weighted(rng, zones, (z) => (z === zones[0] ? 5 : z === zones[1] ? 3 : 2)) : undefined;
    const base = {
      customer: { name: person.name, email: person.email, phone: person.phone },
      fulfillment: plan.fulfillment,
      items: pickLines(zone ? zone.minOrderCents : settings.pickupMinOrderCents),
      ...(plan.slot ? { pickupSlot: { date: plan.slot.date, start: plan.slot.start } } : {}),
      ...(zone ? { delivery: { line1: `${int(rng, 5, 480)} ${pick(rng, STREETS)}`, ...(rng() < 0.4 ? { line2: `Apt ${int(rng, 1, 6)}${pick(rng, ['A', 'B', 'R', 'F'])}` } : {}), city: 'Brooklyn', postalCode: pick(rng, zone.postalCodes) }, ...(rng() < 0.35 ? { addressNotes: pick(rng, DELIVERY_NOTES) } : {}) } : {}),
    };
    const orderCtx = at(ctx, plan.created);
    const created = viaAdmin
      ? await createOrder(orderCtx, req.AdminCreateOrderBody.parse({ ...base, initialStatus: 'pending', internalNotes: 'Phone order taken at the counter', sendEmail: false }),
        { source: 'admin', admin: { byUser: admin, skipChecks: false, initialStatus: 'pending', internalNotes: 'Phone order taken at the counter', sendEmail: false } })
      : await createOrder(orderCtx, req.CreateOrderBody.parse(base), { source: !viaCustomer && plan.index % 13 === 7 ? 'agent' : 'web', user: viaCustomer ? customer : undefined });
    const o = created.order;

    // Money must be exactly what the shared formula says, and the lines must add up.
    const totals = computeTotals({ subtotalCents: o.subtotalCents, deliveryFeeCents: o.deliveryFeeCents, taxRateBps: o.taxRateBps, taxDeliveryFee: o.taxDeliveryFee });
    if (totals.taxCents !== o.taxCents || totals.totalCents !== o.totalCents || o.items.reduce((s, l) => s + l.lineTotalCents, 0) !== o.subtotalCents) {
      throw new Error(`Seeded order ${o.orderNumber} has inconsistent money`);
    }
    await db.update(orders).set({ createdAt: plan.created }).where(eq(orders.id, o.id));

    // Status timeline, every step through changeStatus at its own timestamp.
    const step = (status: OrderStatus, when: Date, extra: { cancelReason?: string; note?: string } = {}) =>
      changeStatus(at(ctx, when), o.id, { status, byUserId: actor.id, email: false, ...extra }, settings);
    const slotAt = plan.slot?.startAt;
    const confirmedAt = later(plan.created, plan.live ? int(rng, 1, 4) : int(rng, 3, 25));
    if (plan.final === 'cancelled') {
      if (rng() < 0.6) await step('cancelled', later(plan.created, int(rng, 5, 90)), { cancelReason: pick(rng, CANCEL_REASONS) });
      else { await step('confirmed', confirmedAt); await step('cancelled', later(confirmedAt, int(rng, 10, 120)), { cancelReason: pick(rng, CANCEL_REASONS) }); }
    } else if (plan.final !== 'pending') {
      await step('confirmed', confirmedAt);
      if (plan.final !== 'confirmed') {
        const readyAt = plan.live ? later(confirmedAt, 1)
          : slotAt ? new Date(Math.max(later(confirmedAt, 2).getTime(), later(slotAt, -int(rng, 8, 15)).getTime())) : later(confirmedAt, int(rng, 25, 45));
        await step('ready', readyAt);
        if (plan.final === 'completed') {
          const doneAt = slotAt ? new Date(Math.max(later(readyAt, 1).getTime(), later(slotAt, int(rng, 3, 25)).getTime())) : later(readyAt, int(rng, 15, 40));
          await step('completed', doneAt);
        }
      }
    }
    result.orders++;
    result.byStatus[plan.final] = (result.byStatus[plan.final] ?? 0) + 1;
  }
  log(`  orders: ${result.orders} (${Object.entries(result.byStatus).map(([k, v]) => `${v} ${k}`).join(', ')})`);

  // ---- inquiries ----
  const silent = at(ctx, now);
  const ago = (days: number, hour = 10) => zonedInstant(addDays(today, -days), hour * 60 + int(rng, 0, 59), tz);
  const catering = [
    { name: 'Laura Benedetti', email: 'laura.benedetti@example.test', phone: '+1 718 555 0171', eventType: 'Office lunch', guests: 35, budgetCents: 80_000, ahead: 21, ago: 1, status: 'new' as const,
      message: 'We are hosting a team lunch for about 35 people and would love soup, a main and bread. Can you do a vegetarian option as well?', preferences: 'Two vegetarian, one gluten-free' },
    { name: 'Omar Haddad', email: 'omar.haddad@example.test', phone: '+1 718 555 0183', eventType: 'Graduation party', guests: 60, budgetCents: 150_000, ahead: 34, ago: 3, status: 'new' as const,
      message: 'Our daughter graduates in a few weeks and we would like family-style trays for around 60 guests in Greenpoint.', preferences: 'No pork' },
    { name: 'Jessica Tran', email: 'jessica.tran@example.test', phone: '+1 718 555 0158', eventType: 'Baby shower', guests: 24, budgetCents: 45_000, ahead: 17, ago: 6, status: 'quoted' as const, quote: 52_800,
      message: 'Looking for a brunch-style spread for 24 guests. Biscuits, soup and something sweet would be perfect.', preferences: 'Nut-free dessert' },
    { name: 'Andre Williams', email: 'andre.williams@example.test', phone: '+1 718 555 0129', eventType: 'Wedding rehearsal dinner', guests: 45, budgetCents: 120_000, ahead: 52, ago: 12, status: 'booked' as const, quote: 112_500,
      message: 'We would like a family-style rehearsal dinner for 45 with the short rib and pot pie. Please send a quote.', preferences: '' },
    { name: 'Colleen Murphy', email: 'colleen.murphy@example.test', phone: '+1 718 555 0147', eventType: 'Corporate event', guests: 150, budgetCents: 200_000, ahead: 12, ago: 18, status: 'declined' as const,
      message: 'Can you cater a conference lunch for 150 people next week?', preferences: '' },
  ];
  for (const c of catering) {
    const row = await submitCatering(silent, req.CateringBody.parse({ name: c.name, phone: c.phone, email: c.email, eventDate: addDays(today, c.ahead), eventType: c.eventType, guests: c.guests, budgetCents: c.budgetCents, preferences: c.preferences || undefined, message: c.message }));
    await db.update(cateringRequests).set({ createdAt: ago(c.ago) }).where(eq(cateringRequests.id, row.id));
    if (c.status === 'quoted' || c.status === 'booked') {
      await replyTo(silent, 'catering', row.id, `Hi ${c.name.split(' ')[0]}, thank you for thinking of us. We would be glad to cook for your ${c.eventType.toLowerCase()}. Our quote for ${c.guests} guests is attached to this note, and I am happy to adjust the menu.`, `Your catering quote from Gathered Ladle`, admin);
    }
    const adminNotes = c.status === 'declined' ? 'Too large for one day of kitchen capacity; offered a smaller order.' : c.status === 'booked' ? 'Deposit received. Menu confirmed by phone.' : '';
    if (c.status !== 'new') await updateCatering(row.id, { status: c.status, ...('quote' in c ? { quotedAmountCents: c.quote } : {}), ...(adminNotes ? { adminNotes } : {}) });
    result.catering++;
  }
  const contacts = [
    { name: 'Ruth Abelman', email: 'ruth.abelman@example.test', ago: 0, status: 'new' as const, message: 'Do you have a gluten-free option for the chicken soup? My mother cannot eat noodles but loves your broth.' },
    { name: 'Theo Park', email: 'theo.park@example.test', phone: '+1 718 555 0165', ago: 2, status: 'new' as const, message: 'What time do you stop taking orders on Saturday? I am hoping to pick up around 8:45 pm.' },
    { name: 'Imani Brooks', email: 'imani.brooks@example.test', ago: 5, status: 'read' as const, message: 'Just wanted to say the pot pie was perfect for our family dinner. Thank you for the care you put into it.' },
    { name: 'Felix Novak', email: 'felix.novak@example.test', ago: 9, status: 'replied' as const, message: 'Do you deliver to 11215? I would love to order but did not see my postal code in the list.' },
  ];
  for (const c of contacts) {
    const row = await submitContact(silent, req.ContactBody.parse({ name: c.name, email: c.email, phone: 'phone' in c ? c.phone : undefined, message: c.message }));
    await db.update(contactMessages).set({ createdAt: ago(c.ago) }).where(eq(contactMessages.id, row.id));
    if (c.status === 'read') await updateContact(silent, row.id, 'read');
    if (c.status === 'replied') await replyTo(silent, 'contact', row.id, 'Hi Felix, thanks for asking. We do not reach 11215 yet, but we are reviewing our zones this fall. Pickup is always available, and I will let you know when that changes.', 'Re: delivery to 11215', admin);
    result.contact++;
  }
  log(`  inquiries: ${result.catering} catering requests, ${result.contact} contact messages`);
  return result;
}
