import { defineConfig, devices } from '@playwright/test';

const isReal = process.env.E2E_MODE === 'real';
const skipWebServer = isReal || process.env.E2E_SKIP_WEBSERVER === '1';
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const apiURL = process.env.E2E_API_URL ?? 'http://localhost:4000';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: isReal ? 240_000 : 60_000,
  expect: {
    timeout: isReal ? 120_000 : 15_000,
  },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: skipWebServer
    ? undefined
    : [
        {
          command: 'pnpm --filter @cop/backend start:memory',
          url: `${apiURL}/health`,
          cwd: '..',
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
          env: {
            ...process.env,
            CHAIN_MODE: 'mock',
            CARDANO_MODE: 'mock',
            MIDNIGHT_MODE: 'mock',
            WEB_ORIGIN: baseURL,
          },
        },
        {
          command: process.env.CI ? 'pnpm --filter @cop/web start' : 'pnpm --filter @cop/web dev',
          url: baseURL,
          cwd: '..',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          env: {
            ...process.env,
            NEXT_PUBLIC_API_URL: apiURL,
          },
        },
      ],
});
