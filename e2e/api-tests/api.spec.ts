import { test, expect } from '../tests/fixtures';

/**
 * Bluestreak API tests: the 4 API-only tests from the full suite, in one file.
 *
 * The code is the same as in tests/security.spec.ts and tests/rest-days.spec.ts (line 54). All 4 passed
 * in the latest full run on 23 Dec 2026 (36/36 passed). The requests go straight from the test to the
 * REST API through Playwright's APIRequestContext (the `api` helper in ../tests/fixtures.ts), with the
 * login token in the "Authorization: Bearer" header. No screens, no clicking.
 *
 * Every test gets a brand-new account (POST /api/auth/register), which is deleted again afterwards.
 * Run only these 4:  cd e2e  ->  npm run test:api
 */

test.describe('Security & privacy (API)', () => {
  // Authentication: no token -> 401 Unauthorized.
  test('requests without a token are refused', async ({ api, account }) => {
    expect((await api.call('GET', `/habits/${account.id}`)).status).toBe(401);
    expect((await api.call('GET', '/me')).status).toBe(401);
  });

  // Authorization: a signed-in user touching someone else's data -> 403 Forbidden.
  test("another user cannot read, change or delete someone else's data", async ({ api, account }) => {
    const intruder = await api.register('intruder');
    try {
      const habit = await api.createHabit(account, { name: 'Private habit' });
      expect((await api.call('GET', `/habits/${account.id}`, intruder.token)).status).toBe(403);
      expect((await api.call('GET', `/history/${account.id}`, intruder.token)).status).toBe(403);
      expect((await api.call('PUT', `/habits/${habit._id}`, intruder.token, { name: 'Hacked' })).status).toBe(403);
      expect((await api.call('POST', `/habits/${habit._id}/pause`, intruder.token)).status).toBe(403);
      expect((await api.call('POST', '/habits/checkin', intruder.token, { habitId: habit._id })).status).toBe(403);
      expect((await api.call('DELETE', `/habits/${habit._id}`, intruder.token)).status).toBe(403);
      expect((await api.call('DELETE', `/users/${account.id}`, intruder.token)).status).toBe(403);

      // Reordering with someone else's ids is silently ignored.
      await api.call('POST', '/habits/reorder', intruder.token, { items: [{ id: habit._id, timeOfDay: 'evening' }] });
      const mine = (await api.habits(account)).habits[0];
      expect(mine.timeOfDay).toBe('anytime');
    } finally {
      await api.deleteAccount(intruder);
    }
  });

  // Input validation: bad input -> 400 Bad Request, never a 500 server error.
  test('bad input is rejected with 400, not a server error', async ({ api, account }) => {
    expect((await api.call('POST', '/habits', account.token, { name: '' })).status).toBe(400);
    expect((await api.call('POST', '/habits', account.token, { name: 'x'.repeat(81) })).status).toBe(400);
    expect((await api.call('POST', '/habits', account.token, { name: 'Ok', scheduleDays: [9] })).status).toBe(400);
    expect((await api.call('POST', '/habits/checkin', account.token, { habitId: 'nope' })).status).toBe(400);
    expect((await api.call('POST', '/rest-days', account.token, { localDate: '2099-01-01' })).status).toBe(400);
  });
});

test.describe('Rest days', () => {
  // Business rule: at most 2 rest days per month -> the 3rd one gets 400.
  test('only 2 rest days per month are allowed', async ({ account, api }) => {
    await api.createHabit(account, { name: 'Run' });
    const today = (await api.habits(account)).localToday as string;
    if (Number(today.slice(8)) < 3) test.skip(true, 'Needs 3 days in the same month; runs from the 3rd onwards.');
    const day = (n: number) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
    expect((await api.call('POST', '/rest-days', account.token, { localDate: today })).status).toBe(200);
    expect((await api.call('POST', '/rest-days', account.token, { localDate: day(1) })).status).toBe(200);
    const third = await api.call('POST', '/rest-days', account.token, { localDate: day(2) });
    expect(third.status).toBe(400);
    expect(third.body.message).toContain('rest days');
  });
});
