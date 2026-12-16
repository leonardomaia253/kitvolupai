import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  use: { baseURL: process.env.E2E_WORKER_URL || 'http://127.0.0.1:4321', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: process.env.E2E_WORKER_URL ? undefined : {
    command: 'pnpm exec astro dev --host 127.0.0.1 --port 4321',
    url: 'http://127.0.0.1:4321/ferramentas/',
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
  },
});
