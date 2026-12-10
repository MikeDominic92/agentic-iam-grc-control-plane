import { defineConfig, devices } from '@playwright/test';

const here = __dirname;
const baseURL = process.env.AEGIS_BASE_URL || process.env.BASE_URL || 'http://127.0.0.1:8133';

export default defineConfig({
  testDir: here,
  testMatch: /.*\.spec\.ts$/,
  timeout: 120_000,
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
    { name: 'chromium', use: { browserName: 'chromium' }, testIgnore: /report\.spec\.ts$/ },
    /* Merges every gate's part file into qa-phase3/qa-report.json once all other specs finish. */
    { name: 'report', use: { browserName: 'chromium' }, testMatch: /report\.spec\.ts$/, dependencies: ['chromium'] },
  ],
  webServer: process.env.AEGIS_BASE_URL || process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run build && npm run preview',
        cwd: `${here}/../frontend`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
