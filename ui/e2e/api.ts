import { request, type APIRequestContext } from '@playwright/test';

export const API = 'http://localhost:4000';
export const UI = 'http://localhost:5173';
export const SETUP_TOKEN = 'e2e-setup-token-123456';
export const ADMIN = { name: 'Owner Olive', email: 'owner@kitchen.test', password: 'correct-horse-battery' };

/** Talks to the real API exactly like the UI does (cookies + CSRF + Origin). Fixtures are created through it, never seeded. */
export class ApiClient {
  private constructor(private readonly ctx: APIRequestContext, private csrf: string) {}
  static async create(): Promise<ApiClient> {
    const ctx = await request.newContext({ baseURL: API });
    const r = await ctx.get('/api/auth/csrf');
    return new ApiClient(ctx, ((await r.json()) as { data: { csrfToken: string } }).data.csrfToken);
  }
  private headers() { return { 'X-CSRF-Token': this.csrf, Origin: UI }; }
  async call<T = unknown>(method: 'post' | 'patch' | 'put' | 'delete' | 'get', path: string, data?: unknown, extra: Record<string, string> = {}): Promise<T> {
    const r = method === 'get' ? await this.ctx.get(path) : await this.ctx[method](path, { data, headers: { ...this.headers(), ...extra } });
    const body = (await r.json()) as { success: boolean; data: T; code?: string; message?: string };
    if (!body.success) throw new Error(`${method.toUpperCase()} ${path} -> ${r.status()} ${body.code}: ${body.message}`);
    return body.data;
  }
  post = <T = unknown>(p: string, d?: unknown, h?: Record<string, string>) => this.call<T>('post', p, d, h);
  patch = <T = unknown>(p: string, d?: unknown) => this.call<T>('patch', p, d);
  put = <T = unknown>(p: string, d?: unknown) => this.call<T>('put', p, d);
  get = <T = unknown>(p: string) => this.call<T>('get', p);
  /** Multipart image upload, exactly like the Media screen does it. */
  async upload<T = { id: string }>(file: { name: string; mimeType: string; buffer: Buffer }, alt: string): Promise<T> {
    const r = await this.ctx.post('/api/admin/media', { multipart: { file, alt }, headers: this.headers() });
    const body = (await r.json()) as { success: boolean; data: T; code?: string; message?: string };
    if (!body.success) throw new Error(`upload -> ${r.status()} ${body.code}: ${body.message}`);
    return body.data;
  }
  dispose() { return this.ctx.dispose(); }
}

export const hours = (open = '08:00', close = '22:00') => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open, close, closed: false }));

/** First-run setup through the real endpoint, then a configured, open shop. */
export async function setupShop(api: ApiClient, over: Record<string, unknown> = {}) {
  await api.post('/api/setup', { setupToken: SETUP_TOKEN, admin: ADMIN, business: { businessName: 'Gathered Ladle Kitchen', currency: 'USD', timezone: 'America/New_York', phone: '+1 555 010 0100', email: 'hello@kitchen.test', address: '12 Maple Street, New York' } });
  await api.patch('/api/admin/settings', {
    weeklyHours: hours(), pickupSlots: { slotLengthMinutes: 30, leadTimeMinutes: 30, daysAhead: 7, capacityPerSlot: 4 }, taxRateBps: 825, pickupMinOrderCents: 1000, ordersOpen: true,
    deliveryZones: [{ name: 'Downtown', postalCodes: ['10001', '10002'], feeCents: 400, minOrderCents: 2000 }],
    seo: { defaultTitle: 'Gathered Ladle Kitchen', defaultDescription: 'Home-cooked family recipes, made fresh and ready for pickup or delivery.' },
    ...over,
  });
}

/** Opens the shop for business (hours, slots, tax, a delivery zone) through the admin API. Needs a logged-in admin client. */
export async function openForBusiness(api: ApiClient): Promise<void> {
  await api.patch('/api/admin/settings', {
    weeklyHours: hours(), pickupSlots: { slotLengthMinutes: 30, leadTimeMinutes: 30, daysAhead: 7, capacityPerSlot: 4 }, taxRateBps: 825, pickupMinOrderCents: 1000, ordersOpen: true,
    deliveryZones: [{ name: 'Downtown', postalCodes: ['10001', '10002'], feeCents: 400, minOrderCents: 2000 }],
    seo: { defaultTitle: 'Gathered Ladle Kitchen', defaultDescription: 'Home-cooked family meals for pickup and delivery.', ogImageMediaId: null },
  });
}

export interface SeededMenu { categories: Record<string, string>; dishes: Record<string, { id: string; slug: string; priceCents: number }> }
export async function seedMenu(api: ApiClient): Promise<SeededMenu> {
  const cat = async (name: string) => (await api.post<{ id: string }>('/api/admin/categories', { name })).id;
  const mains = await cat('Mains');
  const sides = await cat('Sides');
  const veg = (await api.post<{ id: string }>('/api/admin/tags', { name: 'Vegetarian', kind: 'dietary' })).id;
  const nuts = (await api.post<{ id: string }>('/api/admin/tags', { name: 'Nuts', kind: 'allergen' })).id;
  const dish = async (name: string, priceCents: number, categoryId: string, extra: object = {}) => {
    const d = await api.post<{ id: string; slug: string }>('/api/admin/menu', { name, priceCents, categoryId, ...extra });
    return { id: d.id, slug: d.slug, priceCents };
  };
  return {
    categories: { mains, sides },
    dishes: {
      dal: await dish('Dal Tadka', 1200, mains, { description: 'Slow-cooked yellow lentils tempered with garlic, cumin and ghee.', tagIds: [veg], featured: true, badge: 'Family favourite', ingredients: ['lentils', 'ghee', 'garlic', 'cumin'], servesMin: 2, servesMax: 3 }),
      curry: await dish('Butter Chicken', 1650, mains, { description: 'Tender chicken in a creamy tomato gravy.', allergenIds: [nuts], featured: true, compareAtPriceCents: 1900 }),
      rice: await dish('Jeera Rice', 450, sides, { description: 'Fragrant basmati with toasted cumin.', tagIds: [veg] }),
      naan: await dish('Garlic Naan', 350, sides, { description: 'Blistered flatbread brushed with garlic butter.', tagIds: [veg] }),
    },
  };
}

/** A real, photographic-ish JPEG (noise + gradient) so image pipelines and layout have something genuine to chew on. */
export async function sampleImage(width = 1600, height = 1067, hue = 18): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 3;
    const n = (Math.sin(x * 0.03 + hue) + Math.cos(y * 0.04)) * 30 + Math.random() * 25;
    raw[i] = Math.max(0, Math.min(255, 150 + (x / width) * 90 + n));
    raw[i + 1] = Math.max(0, Math.min(255, 90 + (y / height) * 70 + n * 0.6));
    raw[i + 2] = Math.max(0, Math.min(255, 60 + n * 0.4));
  }
  return sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 82 }).toBuffer();
}

/** Fills every storefront section through the admin API: hero image, trust/how/why, testimonials, FAQ, services, catering banner. */
export async function seedContent(api: ApiClient): Promise<{ heroId: string }> {
  const hero = await api.upload<{ id: string }>({ name: 'hero.jpg', mimeType: 'image/jpeg', buffer: await sampleImage() }, 'A table set with bowls of dal, rice and warm bread');
  await api.put('/api/admin/content/home', {
    hero: { eyebrow: 'Family kitchen', headline: 'Home-cooked food, made with care', subheadline: 'Fresh meals from our family kitchen, ready for pickup or delivered to your door.', imageMediaId: hero.id, primaryCta: { label: 'See the menu', href: '/menu' }, secondaryCta: { label: 'Cater an event', href: '/catering' } },
    trustItems: [{ icon: 'leaf', label: 'Fresh ingredients' }, { icon: 'clock', label: 'Ready in 30 minutes' }, { icon: 'heart', label: 'Family recipes' }],
    howItWorks: [{ icon: 'utensils', title: 'Choose your dishes', body: 'Browse the menu and add what you like.' }, { icon: 'calendar', title: 'Pick a time', body: 'Choose a pickup slot or delivery.' }, { icon: 'bag', title: 'Enjoy', body: 'Collect it or we bring it to you.' }],
    whyUs: [{ icon: 'shield', title: 'Cooked to order', body: 'Nothing sits on a shelf.' }, { icon: 'star', title: 'Loved by neighbours', body: 'Our regulars keep coming back.' }],
    cateringBanner: { active: true, title: 'Feeding a crowd?', body: 'We cater birthdays, gatherings and office lunches.', imageMediaId: null },
    finalCta: { title: 'Hungry yet?', body: 'Order now and we will start cooking.' },
  });
  await api.post('/api/admin/testimonials', { quote: 'The dal tastes just like my grandmother made it.', authorName: 'Meera K.', authorDetail: 'Regular customer', rating: 5, published: true });
  await api.post('/api/admin/testimonials', { quote: 'Always on time and still hot when it arrives.', authorName: 'Daniel R.', rating: 5, published: true });
  await api.post('/api/admin/faqs', { question: 'Do you deliver?', answer: 'Yes, within our delivery zones. Enter your postal code at checkout to check.', published: true });
  await api.post('/api/admin/faqs', { question: 'How far ahead can I order?', answer: 'You can book a pickup slot up to a week ahead.', published: true });
  await api.post('/api/admin/services', { title: 'Weekly meal plans', summary: 'A rotating menu delivered every week.', body: '## How it works\n\nPick your days and we cook fresh.', published: true });
  return { heroId: hero.id };
}
