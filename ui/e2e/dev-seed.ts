// Fills a running dev stack (node e2e/stack.mjs) with realistic data through the public API, for manual audits.
import { ApiClient, seedContent, seedMenu, setupShop } from './api';
const api = await ApiClient.create();
await setupShop(api);
await seedMenu(api);
await seedContent(api);
await api.dispose();
console.log('seeded');
