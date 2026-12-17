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
    command: 'node scripts/start-e2e-worker.mjs',
    url: 'http://127.0.0.1:4321/ferramentas/',
    reuseExistingServer: false,
    timeout: 180000,
  },
});
