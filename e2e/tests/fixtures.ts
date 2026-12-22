import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';

export const API_URL = process.env.E2E_API_URL || 'http://localhost:5000/api';
export const TIMEZONE = 'Asia/Kolkata';
export const PASSWORD = 'e2e-Secret1';

export type Account = {
  token: string;
  id: string;
  name: string;
  email: string;
  password: string;
  user: Record<string, unknown>;
};

/** A unique, obviously-fake email so test accounts never collide with real ones. */
export function uniqueEmail(tag = 'user') {
  return `e2e+${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@bluestreak.test`;
}

/** Today's weekday in the test timezone, 1 = Monday … 7 = Sunday (same numbering as the app). */
export function todayWeekday(): number {
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: TIMEZONE }).format(new Date());
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(name) + 1;
}

/** Thin wrapper around the REST API, used to set up data quickly (the UI itself is what we test). */
export class Api {
  constructor(private request: APIRequestContext) {}

  async call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, token?: string, data?: unknown) {
    const res = await this.request.fetch(`${API_URL}${path}`, {
      method,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      data
    });
    let body: any = null;
    try { body = await res.json(); } catch { /* empty body */ }
    return { status: res.status(), body };
  }

  async register(tag = 'user'): Promise<Account> {
    const email = uniqueEmail(tag);
    const name = `E2E ${tag}`;
    const res = await this.call('POST', '/auth/register', undefined, { name, email, password: PASSWORD, timezone: TIMEZONE });
    expect(res.status, `register ${email}: ${JSON.stringify(res.body)}`).toBe(201);
    return { token: res.body.token, id: res.body.user.id, name, email, password: PASSWORD, user: res.body.user };
  }

  async deleteAccount(account: Pick<Account, 'id' | 'token'>) {
    return this.call('DELETE', `/users/${account.id}`, account.token);
  }

  async createHabit(account: Account, habit: { name: string; description?: string; scheduleDays?: number[]; timeOfDay?: string; iconEmoji?: string }) {
    const res = await this.call('POST', '/habits', account.token, habit);
    expect(res.status, `create habit: ${JSON.stringify(res.body)}`).toBe(201);
    return res.body as { _id: string; name: string };
  }

  async habits(account: Account) {
    return (await this.call('GET', `/habits/${account.id}`, account.token)).body;
  }
}

/** Open the app already signed in as `account` (skips the login form for speed). */
export async function openSignedIn(page: Page, account: Account, options: { showTips?: boolean } = {}) {
  await page.goto('/');
  await page.evaluate(({ token, user, showTips }) => {
    localStorage.setItem('habit-tracker-token', token);
    localStorage.setItem('habit-tracker-user', JSON.stringify(user));
    if (!showTips) {
      localStorage.setItem('habit-tracker-hide-reminder-tip', '1');
      localStorage.setItem('habit-tracker-hide-guide', '1');
    }
  }, { token: account.token, user: account.user, showTips: Boolean(options.showTips) });
  await page.reload();
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
}

type Fixtures = {
  api: Api;
  account: Account;
  diagnostics: void;
};

export const test = base.extend<Fixtures>({
  api: async ({ request }, use) => {
    await use(new Api(request));
  },

  // A brand-new user for each test, deleted afterwards even if the test fails.
  account: async ({ api }, use, testInfo) => {
    const account = await api.register(testInfo.title.replace(/\W+/g, '-').slice(0, 20).toLowerCase() || 'user');
    await use(account);
    await api.deleteAccount(account);
  },

  // Runs for every test: records browser console errors, page crashes and failed API calls,
  // and attaches them to the test so failed tests show their logs in the report.
  diagnostics: [async ({ page }, use, testInfo) => {
    const logs: string[] = [];
    const stamp = () => new Date().toISOString().slice(11, 23);
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') logs.push(`[${stamp()}] console.${msg.type()}: ${msg.text()}`);
    });
    page.on('pageerror', (err) => logs.push(`[${stamp()}] page error: ${err.message}`));
    page.on('requestfailed', (req) => logs.push(`[${stamp()}] request failed: ${req.method()} ${req.url()} — ${req.failure()?.errorText}`));
    let problems = 0;
    page.on('console', (msg) => { if (msg.type() === 'error') problems++; });
    page.on('pageerror', () => problems++);
    page.on('response', async (res) => {
      if (!res.url().includes('/api/')) return;
      const line = `[${stamp()}] API ${res.status()}: ${res.request().method()} ${res.url().replace(/^https?:\/\/[^/]+/, '')}`;
      if (res.status() >= 400) {
        problems++;
        let detail = '';
        try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
        logs.push(`${line}  ⚠ ${detail}`);
      } else {
        logs.push(line);
      }
    });

    await use();

    // Failed tests always get the full log; passing tests only when something looked wrong.
    const failed = testInfo.status !== testInfo.expectedStatus;
    if (failed || problems > 0) {
      const body = logs.length ? logs.join('\n') : 'No browser errors or API calls were recorded.';
      await testInfo.attach('browser-and-network-log', { body, contentType: 'text/plain' });
    }
  }, { auto: true }]
});

export { expect };
