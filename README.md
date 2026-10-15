# Gathered Ladle

Storefront + admin panel for a small family kitchen (pickup and local delivery).

**Status: Phase 2 (API contract) complete, awaiting review.** See `docs/DATABASE.md`, `docs/API.md`, `docs/openapi.json`.

```
shared/   enums, limits, money/tax/slot/zone rules, Zod schemas + endpoint registry + OpenAPI builder
server/   Mongoose models, docs router (/api/docs), tests (route implementation arrives in Phase 3)
docs/     DATABASE.md, API.md + openapi.json (generated: npm run docs:api -w server)
```

```bash
npm install
npm run typecheck && npm run lint
npm test            # server DB tests need mongodb-memory-server to download a mongod binary
```
