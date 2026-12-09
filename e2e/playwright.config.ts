import { defineConfig, devices } from '@playwright/test';

const here = __dirname;
const baseURL = process.env.AEGIS_BASE_URL || 'http://127.0.0.1:8133';

export default defineConfig({
  testDir: here,
  testMatch: /.*\.spec\.ts$/,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  reporter: [['list']],
  outputDir: `${here}/test-results`,
  use: {
    baseURL,
    headless: true,
    acceptDownloads: true,
    trace: 'off',
    ...devices['Desktop Chrome'],
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' }, grepInvert: /@card/ },
    /* The card capture resets the shared demo database, so it runs only after every other test. */
    { name: 'card', use: { browserName: 'chromium' }, grep: /@card/, dependencies: ['chromium'] },
  ],
  webServer: process.env.AEGIS_BASE_URL
    ? undefined
    : {
        command: 'npm run build && npm run preview',
        cwd: `${here}/../frontend`,
        url: baseURL,
        reuseExistingServer: true,
        timeout: 180_000,
      },
});
