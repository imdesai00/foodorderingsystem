// Applies pending migrations using DATABASE_URL: `npm run db:migrate`.
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, runMigrations } from '../src/db/client.js';

const config = loadConfig();
const handle = connectDb({ url: config.databaseUrl, max: 1, ssl: config.dbSsl });
try {
  await runMigrations(handle);
  console.log('migrations applied');
} finally {
  await disconnectDb();
}
