# Gathered Ladle

Storefront + admin panel for a small family kitchen (pickup and local delivery).

**Status: Phase 1 (database design) complete.** See `docs/DATABASE.md`.

```
shared/   enums, limits, money/tax/slot/zone rules (pure, tested)
server/   Mongoose models + tests (API arrives in Phase 3)
docs/     DATABASE.md
```

```bash
npm install
npm run typecheck && npm run lint
npm test            # server DB tests need mongodb-memory-server to download a mongod binary
```
