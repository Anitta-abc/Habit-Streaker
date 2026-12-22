import { test, expect, openSignedIn } from './fixtures';

test.describe('Rest days', () => {
  test('taking a rest day locks check-ins for every habit and shows how many are left', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Run' });
    await api.createHabit(account, { name: 'Read' });
    await openSignedIn(page, account);

    await expect(page.locator('.section-tools')).toContainText('2 left');
    await page.locator('.section-tools').getByRole('button', { name: /Rest day/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Take a rest day?');
    await expect(dialog).toContainText('Check-ins are turned off for that day');
    await expect(dialog).toContainText('2 of 2 left');
    await dialog.getByRole('button', { name: 'Use rest day' }).click();

    const banner = page.locator('.note.rest');
    await expect(banner).toContainText('Today is a rest day. Your streak is safe.');
    await expect(banner).toContainText('1 of 2 rest days left');
    await expect(page.locator('article.habit-card').getByText('Resting today')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Check in' })).toHaveCount(0);
  });

  test('new habits can still be added on a rest day, but not checked in', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Run' });
    await api.call('POST', '/rest-days', account.token, {});
    await openSignedIn(page, account);

    const form = page.locator('form.add-card');
    await expect(form.locator('.add-hint')).toContainText('Today is a rest day');
    await form.getByPlaceholder('Habit name, e.g. Drink 2L water').fill('Floss');
    await form.getByRole('button', { name: 'Add habit' }).click();
    const floss = page.locator('article.habit-card', { hasText: 'Floss' });
    await expect(floss.getByText('Resting today')).toBeVisible();

    // The server enforces the lock too, not just the UI.
    const habit = (await api.habits(account)).habits.find((h: { name: string }) => h.name === 'Floss');
    const res = await api.call('POST', '/habits/checkin', account.token, { habitId: habit._id });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/rest day/i);
  });

  test('undoing the rest day turns check-ins back on', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Run' });
    await api.call('POST', '/rest-days', account.token, {});
    await openSignedIn(page, account);

    await page.locator('.note.rest').getByRole('button', { name: 'Undo rest day' }).click();
    await expect(page.locator('.note.rest')).toHaveCount(0);
    await page.getByRole('button', { name: 'Check in' }).click();
    await expect(page.locator('article.habit-card').getByText('Done', { exact: true })).toBeVisible();
  });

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
