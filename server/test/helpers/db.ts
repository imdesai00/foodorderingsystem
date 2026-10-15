import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { syncAllIndexes } from '../../src/models/index.js';

let server: MongoMemoryServer | undefined;

/** Starts an in-memory mongod, connects, and builds every declared index so unique/partial indexes are really enforced. */
export async function connectTestDb(): Promise<void> {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri(), { dbName: 'gl_test' });
  await syncAllIndexes();
}

export async function clearTestDb(): Promise<void> {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
}

export async function disconnectTestDb(): Promise<void> {
  await mongoose.disconnect();
  await server?.stop();
}
