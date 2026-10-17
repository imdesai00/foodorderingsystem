// Applies pending migrations using DATABASE_URL: `npm run db:migrate`.
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, runMigrations } from '../src/db/client.js';

const config = loadConfig();
// MIGRATION_DATABASE_URL (a schema-owning role) wins over DATABASE_URL when both are set.
const handle = connectDb({ url: config.migrationDatabaseUrl ?? config.databaseUrl, max: 2, ssl: config.dbSsl });
try {
  await runMigrations(handle);
  console.log('migrations applied');
} finally {
  await disconnectDb();
}
