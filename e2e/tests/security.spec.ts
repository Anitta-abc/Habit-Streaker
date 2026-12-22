import { test, expect } from './fixtures';

// API-level checks: one user must never be able to see or change another user's data.
test.describe('Security & privacy (API)', () => {
  test('requests without a token are refused', async ({ api, account }) => {
    expect((await api.call('GET', `/habits/${account.id}`)).status).toBe(401);
    expect((await api.call('GET', '/me')).status).toBe(401);
  });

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

  test('bad input is rejected with 400, not a server error', async ({ api, account }) => {
    expect((await api.call('POST', '/habits', account.token, { name: '' })).status).toBe(400);
    expect((await api.call('POST', '/habits', account.token, { name: 'x'.repeat(81) })).status).toBe(400);
    expect((await api.call('POST', '/habits', account.token, { name: 'Ok', scheduleDays: [9] })).status).toBe(400);
    expect((await api.call('POST', '/habits/checkin', account.token, { habitId: 'nope' })).status).toBe(400);
    expect((await api.call('POST', '/rest-days', account.token, { localDate: '2099-01-01' })).status).toBe(400);
  });
});
