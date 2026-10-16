// Opt-in development/demo seed: `npm run db:seed -w server` (or db:seed:reset). Never runs automatically; the Setup Wizard stays the production path.
// Flags: --reset  --yes-delete-everything  --with-users  --with-orders[=N]  --no-images  --help
import { existsSync } from 'node:fs';
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, runMigrations } from '../src/db/client.js';
import { createMailer } from '../src/services/mail.js';
import { createStorage } from '../src/services/storage.js';
import { DEFAULT_ORDER_COUNT, MAX_ORDER_COUNT, runSeed, SeedError, type SeedCredential, type SeedOptions } from '../seeds/seed.js';

const USAGE = `Usage: npm run db:seed -w server -- [flags]

  (no flags)              seed an EMPTY database: shop, menu, content, first admin, images
  --reset                 delete ALL data first (refused when NODE_ENV=production unless --yes-delete-everything)
  --yes-delete-everything confirm --reset in production
  --with-users            also create a demo staff member and a demo customer
  --with-orders[=N]       also create N (default ${DEFAULT_ORDER_COUNT}) historical orders over the last 30 days, plus catering requests and messages
  --no-images             skip generating and uploading images

Environment: DATABASE_URL (required), SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_STAFF_PASSWORD, SEED_CUSTOMER_PASSWORD (generated and printed once when unset).`;

function parseArgs(argv: string[]): Pick<SeedOptions, 'reset' | 'yesDeleteEverything' | 'withUsers' | 'withOrders' | 'images'> | 'help' {
  const o: ReturnType<typeof parseArgs> & object = { reset: false, yesDeleteEverything: false, withUsers: false, withOrders: 0, images: true };
  for (const a of argv) {
    if (a === '--help' || a === '-h') return 'help';
    else if (a === '--reset') o.reset = true;
    else if (a === '--yes-delete-everything') o.yesDeleteEverything = true;
    else if (a === '--with-users') o.withUsers = true;
    else if (a === '--no-images') o.images = false;
    else if (a === '--with-orders') o.withOrders = DEFAULT_ORDER_COUNT;
    else if (a.startsWith('--with-orders=')) {
      const n = Number(a.slice('--with-orders='.length));
      if (!Number.isInteger(n) || n < 1 || n > MAX_ORDER_COUNT) throw new SeedError('INVALID_OPTIONS', `--with-orders=N needs an integer between 1 and ${MAX_ORDER_COUNT}`);
      o.withOrders = n;
    } else throw new SeedError('INVALID_OPTIONS', `Unknown option: ${a}\n\n${USAGE}`);
  }
  return o;
}

/** Generated passwords are shown here once and nowhere else (not logged, not written to disk). Supplied passwords are never echoed. */
function printCredentials(rows: [string, SeedCredential | undefined][]): void {
  const lines = rows.filter((r): r is [string, SeedCredential] => !!r[1]).map(([role, c]) =>
    `  ${role.padEnd(9)} ${c.email}   ${c.password ? `password: ${c.password}   (generated, shown once)` : 'password: from your SEED_*_PASSWORD environment variable'}`);
  console.log(`\nSign-in details (development only):\n${lines.join('\n')}\n`);
}

async function main(): Promise<void> {
  try { process.loadEnvFile(); } catch { /* no .env file: use the real environment */ }
  const args = parseArgs(process.argv.slice(2));
  if (args === 'help') { console.log(USAGE); return; }
  const config = loadConfig();
  const handle = connectDb({ url: config.databaseUrl, max: 4, ssl: config.dbSsl });
  try {
    const target = new URL(config.databaseUrl);
    console.log(`Seeding ${target.hostname}${target.port ? `:${target.port}` : ''}${target.pathname} (NODE_ENV=${config.env}, storage=${config.storage.driver})`);
    await runMigrations(handle);
    const ctx = { config, mailer: createMailer(config), storage: createStorage(config), now: () => new Date(), aiModel: () => undefined };
    const r = await runSeed({ ...args, ctx, log: (l) => console.log(l) });
    printCredentials([['admin', r.admin], ['staff', r.staff], ['customer', r.customer]]);
    console.log(`Done: ${r.counts.dishes} dishes, ${r.counts.images} images${r.demo ? `, ${r.demo.orders} orders` : ''}. Start the app and sign in at /login.\nThis is demo data: never run it against a production database.`);
  } finally {
    await disconnectDb();
  }
}

main().catch((e: unknown) => {
  if (e instanceof SeedError) console.error(`\nSeed refused/failed [${e.code}]: ${e.message}`);
  else console.error('\nSeed failed:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
