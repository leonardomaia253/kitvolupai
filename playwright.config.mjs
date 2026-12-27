import { defineConfig, devices } from '@playwright/test';

const port = process.env.E2E_PORT || '4321';
const localUrl = 'http://127.0.0.1:' + port;

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  expect: { timeout: 10000 },
  use: { baseURL: process.env.E2E_WORKER_URL || localUrl, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: process.env.E2E_WORKER_URL ? undefined : {
    command: 'node scripts/start-e2e-worker.mjs',
    url: localUrl + '/ferramentas/',
    reuseExistingServer: false,
    timeout: 600000,
  },
});
