import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@gl/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) } },
  test: { include: ['test/**/*.test.ts'], globalSetup: ['test/globalSetup.ts'], testTimeout: 30_000, hookTimeout: 120_000, fileParallelism: false },
});
