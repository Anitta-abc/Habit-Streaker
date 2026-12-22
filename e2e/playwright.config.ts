import { defineConfig, devices } from '@playwright/test';

/**
 * Bluestreak end-to-end tests.
 *
 * - Starts the backend (port 5000) and frontend (port 5173) automatically if they aren't running,
 *   and reuses them if they are.
 * - Every test signs up its own throw-away account (e2e+…@bluestreak.test) and deletes it afterwards,
 *   so your real data is never touched.
 * - Reports: reports/Bluestreak-Test-Report.html (one downloadable file: passed tests, bugs, logs,
 *   screenshots) and reports/playwright-html (Playwright's own report with step-by-step traces).
 */
const APP_URL = process.env.E2E_APP_URL || 'http://localhost:5173';
const API_URL = process.env.E2E_API_URL || 'http://localhost:5000/api';

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,          // tests share one dev server + one cloud database: keep it gentle
  workers: 2,
  retries: process.env.CI ? 2 : 1, // a test that fails, then passes on retry, is reported as "flaky"
  reporter: [
    ['list'],
    ['./reporters/bug-report.ts', { outputFile: 'reports/Bluestreak-Test-Report.html' }],
    ['html', { outputFolder: 'reports/playwright-html', open: 'never' }],
    ['json', { outputFile: 'reports/results.json' }]
  ],
  use: {
    baseURL: APP_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
    timezoneId: 'Asia/Kolkata',
    locale: 'en-US'
  },
  metadata: { app: 'Bluestreak habit tracker', appUrl: APP_URL, apiUrl: API_URL },
  projects: [
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, grepInvert: /@mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@mobile/ }
  ],
  webServer: [
    {
      command: 'npm run dev',
      cwd: '../server',
      url: `${API_URL}/me`,            // answers 401 without a token, which counts as "up"
      reuseExistingServer: true,
      timeout: 60_000,
      stdout: 'ignore',
      stderr: 'pipe'
    },
    {
      command: 'npm run dev',
      cwd: '../client',
      url: APP_URL,
      reuseExistingServer: true,
      timeout: 60_000,
      stdout: 'ignore',
      stderr: 'pipe'
    }
  ]
});
