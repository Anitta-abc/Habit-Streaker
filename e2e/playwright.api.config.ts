import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * Runs only the 4 API tests in api-tests/. The full 36-test suite stays in tests/ and is unchanged.
 * Only the backend is started (the API tests never open the app's screens), and the report goes to
 * reports/api-html, so the main report is left alone.
 *
 *   cd e2e  ->  npm run test:api
 */
export default defineConfig({
  ...base,
  testDir: './api-tests',
  outputDir: './test-results/api',
  reporter: [['list'], ['html', { outputFolder: 'reports/api-html', open: 'never' }]],
  projects: [{ name: 'api' }],
  webServer: Array.isArray(base.webServer) ? base.webServer.slice(0, 1) : base.webServer
});
