import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ORDER_STATUSES, ROLES, TAG_KINDS } from '@gl/shared';
import { createDb, type DbHandle } from '../../src/db/client.js';
import { UPDATED_AT_TABLES } from '../../src/db/schema.js';
import { createTestDatabase, type TestDatabase } from '../helpers/pg.js';

let tdb: TestDatabase;
let h: DbHandle;
beforeAll(async () => { tdb = await createTestDatabase(); h = createDb({ url: tdb.url, max: 2 }); });
afterAll(async () => { await h.close(); await tdb.drop(); });

const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await h.pool.query(text, params)).rows as T[];

describe('migrations', () => {
  it('create every table in the design', async () => {
    const rows = await q<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public' order by 1");
    expect(rows.map((r) => r.tablename)).toEqual([
      'audit_logs', 'business_hours', 'categories', 'catering_replies', 'catering_requests', 'closures', 'contact_messages', 'contact_replies',
      'delivery_zone_postal_codes', 'delivery_zones', 'faqs', 'home_blocks', 'home_content', 'home_trust_items', 'media', 'media_variants', 'menu_item_images',
      'menu_item_tags', 'menu_items', 'order_items', 'order_status_history', 'orders', 'rate_limits', 'services', 'settings', 'settings_social_links', 'slot_usage',
      'tags', 'testimonials', 'user_addresses', 'users',
    ]);
  });
  it('enums match the @gl/shared constants exactly', async () => {
    const vals = async (t: string) => (await q<{ v: string }>('select unnest(enum_range(null::' + t + '))::text as v')).map((r) => r.v);
    expect(await vals('user_role')).toEqual([...ROLES]);
    expect(await vals('order_status')).toEqual([...ORDER_STATUSES]);
    expect(await vals('tag_kind')).toEqual([...TAG_KINDS]);
  });
  it('every table that carries updated_at has the trigger', async () => {
    const rows = await q<{ t: string }>("select event_object_table as t from information_schema.triggers where trigger_name like '%_set_updated_at'");
    expect(rows.map((r) => r.t).sort()).toEqual([...UPDATED_AT_TABLES].sort());
  });
  it('the order number sequence and extensions exist', async () => {
    expect((await q("select 1 from pg_sequences where sequencename = 'order_number_seq'")).length).toBe(1);
    expect((await q("select 1 from pg_extension where extname = 'pg_trgm'")).length).toBe(1);
  });
  it('is idempotent: running the migrations again changes nothing', async () => {
    const { runMigrations } = await import('../../src/db/client.js');
    await expect(runMigrations(h)).resolves.toBeUndefined();
  });
});
