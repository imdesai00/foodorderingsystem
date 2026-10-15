import { defineConfig, devices } from '@playwright/test';

/** Chromium is pre-installed in this environment; point at it instead of downloading a browser. */
const executablePath = process.env.PW_CHROMIUM ?? '/opt/pw-browsers/chromium';

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure', launchOptions: { executablePath, args: ['--no-sandbox'] } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath, args: ['--no-sandbox'] } } }],
  webServer: [
    { command: 'node e2e/stack.mjs', url: 'http://localhost:4000/health', reuseExistingServer: false, timeout: 120_000, stdout: 'pipe', stderr: 'pipe' },
    { command: 'npx vite --port 5173 --strictPort', url: 'http://localhost:5173', reuseExistingServer: false, timeout: 60_000 },
  ],
});
