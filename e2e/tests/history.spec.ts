import { readFile } from 'node:fs/promises';
import { test, expect, openSignedIn } from './fixtures';

test.describe('History & export', () => {
  test('a check-in appears in history as On Time with an Undo button', async ({ page, account, api }) => {
    const habit = await api.createHabit(account, { name: 'Push-ups' });
    await api.call('POST', '/habits/checkin', account.token, { habitId: habit._id });
    await openSignedIn(page, account);

    await page.locator('.sidebar').getByRole('button', { name: 'History & Backfill' }).click();
    await expect(page.getByRole('heading', { name: 'History & Backfill' })).toBeVisible();
    const row = page.locator('tbody tr', { hasText: 'Push-ups' });
    await expect(row).toContainText('On Time');
    await expect(row).toContainText('Logged the same day');
    await expect(row.getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  test('the status guide explains every status', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Anything' });
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'History & Backfill' }).click();
    const guide = page.locator('.guide-card');
    await expect(guide).toContainText('What the statuses mean');
    for (const status of ['On Time', 'Backfilled', 'Missed', 'Rest day']) await expect(guide).toContainText(status);
  });

  test('a rest day shows in history and can be undone there', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Run' });
    await api.call('POST', '/rest-days', account.token, {});
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'History & Backfill' }).click();
    const row = page.locator('tbody tr', { hasText: 'All habits' });
    await expect(row).toContainText('Rest day');
    await row.getByRole('button', { name: 'Undo rest day' }).click();
    await expect(page.locator('tbody tr', { hasText: 'All habits' })).toHaveCount(0);
  });

  test('Export CSV downloads the history as a spreadsheet file', async ({ page, account, api }) => {
    const habit = await api.createHabit(account, { name: 'Meditate' });
    await api.call('POST', '/habits/checkin', account.token, { habitId: habit._id });
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'History & Backfill' }).click();
    await expect(page.locator('tbody tr', { hasText: 'Meditate' })).toBeVisible();

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^bluestreak-history-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = await readFile(await file.path(), 'utf8');
    expect(text).toContain('Date,Weekday,Habit,Status,Logged on');
    expect(text).toContain('Meditate,On Time');
  });

  test('the status filter narrows the table', async ({ page, account, api }) => {
    const habit = await api.createHabit(account, { name: 'Walk' });
    await api.call('POST', '/habits/checkin', account.token, { habitId: habit._id });
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'History & Backfill' }).click();
    await page.getByLabel('Filter by status').selectOption('Missed');
    await expect(page.getByText('No history for this filter yet.')).toBeVisible();
    await page.getByLabel('Filter by status').selectOption('On Time');
    await expect(page.locator('tbody tr', { hasText: 'Walk' })).toBeVisible();
  });
});
