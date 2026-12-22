import { test, expect, openSignedIn, todayWeekday } from './fixtures';
import type { Page } from '@playwright/test';

const card = (page: Page, name: string) => page.locator('article.habit-card', { has: page.getByRole('heading', { name, exact: true }) });
const addForm = (page: Page) => page.locator('form.add-card');

test.describe('Habits on the dashboard', () => {
  test('add a habit, check in, and undo', async ({ page, account }) => {
    await openSignedIn(page, account);

    await addForm(page).getByPlaceholder('Habit name, e.g. Drink 2L water').fill('Drink 2L water');
    await addForm(page).getByPlaceholder('Description (optional)').fill('Eight glasses');
    await addForm(page).getByRole('button', { name: 'Add habit' }).click();
    await expect(page.getByRole('status')).toContainText('“Drink 2L water” added');

    const water = card(page, 'Drink 2L water');
    await expect(water).toBeVisible();
    await expect(page.locator('.ring-label')).toContainText('0/1');

    await water.getByRole('button', { name: 'Check in' }).click();
    await expect(water.getByText('Done', { exact: true })).toBeVisible();
    await expect(water).toContainText('1-day streak');
    await expect(page.locator('.ring-label')).toContainText('1/1');
    await expect(page.getByText('Every habit is done today. Wonderful work!')).toBeVisible();

    await water.getByRole('button', { name: 'Undo' }).click();
    await expect(water.getByRole('button', { name: 'Check in' })).toBeVisible();
    await expect(page.locator('.ring-label')).toContainText('0/1');
  });

  test('duplicate habit names are rejected with a friendly message', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Read 20 pages' });
    await openSignedIn(page, account);
    await addForm(page).getByPlaceholder('Habit name, e.g. Drink 2L water').fill('read 20 PAGES');
    await addForm(page).getByRole('button', { name: 'Add habit' }).click();
    await expect(page.getByRole('status')).toContainText('You already track a habit with this exact name.');
  });

  test('edit a habit name and description', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Stretch' });
    await openSignedIn(page, account);
    await card(page, 'Stretch').hover();
    await page.getByRole('button', { name: 'Edit Stretch' }).click();
    const form = page.locator('form.habit-card.editing');
    await form.getByLabel('Name').fill('Stretch 10 min');
    await form.getByLabel('Description').fill('Hips and shoulders');
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(card(page, 'Stretch 10 min')).toContainText('Hips and shoulders');
  });

  test('a habit scheduled on other days shows "Not scheduled today" and does not count today', async ({ page, account }) => {
    await openSignedIn(page, account);
    const today = todayWeekday();
    const form = addForm(page);
    await form.getByPlaceholder('Habit name, e.g. Drink 2L water').fill('Weekly review');

    // Start from "every day" and switch today's weekday off.
    const dayName = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][today - 1]!;
    await form.getByRole('button', { name: dayName, exact: true }).click();
    await expect(form.getByRole('button', { name: dayName, exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(form.locator('.add-hint')).toContainText('Other days are off');
    await form.getByRole('button', { name: 'Add habit' }).click();

    const review = card(page, 'Weekly review');
    await expect(review.getByText('Not scheduled today')).toBeVisible();
    await expect(review.getByRole('button', { name: 'Do it anyway' })).toBeVisible();
    await expect(page.getByText('Nothing is scheduled today. Enjoy your day off!')).toBeVisible();
  });

  test('presets set the schedule (Weekdays / Weekends / Every day)', async ({ page, account }) => {
    await openSignedIn(page, account);
    const form = addForm(page);
    await form.getByRole('button', { name: 'Weekends' }).click();
    await expect(form.getByRole('button', { name: 'Sat' })).toHaveAttribute('aria-pressed', 'true');
    await expect(form.getByRole('button', { name: 'Mon' })).toHaveAttribute('aria-pressed', 'false');
    await form.getByRole('button', { name: 'Weekdays' }).click();
    await expect(form.getByRole('button', { name: 'Sat' })).toHaveAttribute('aria-pressed', 'false');
    await form.getByRole('button', { name: 'Every day' }).click();
    await expect(form.locator('.add-hint')).toContainText('Repeats every day');
  });

  test('time of day groups habits into coloured sections', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Meditate', timeOfDay: 'morning' });
    await api.createHabit(account, { name: 'Journal', timeOfDay: 'evening' });
    await openSignedIn(page, account);
    await expect(page.locator('.habit-group[data-slot="morning"]')).toContainText('Meditate');
    await expect(page.locator('.habit-group[data-slot="evening"]')).toContainText('Journal');
    await expect(page.locator('.habit-group[data-slot="morning"] .slot-pill')).toContainText('Morning');
  });

  test('pause a habit, see it in Paused habits, then resume it', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Guitar practice' });
    await api.createHabit(account, { name: 'Walk' });
    await openSignedIn(page, account);

    await card(page, 'Guitar practice').hover();
    await page.getByRole('button', { name: 'Pause Guitar practice' }).click();
    await expect(page.getByRole('status')).toContainText('is paused');
    await expect(card(page, 'Guitar practice')).toHaveCount(0);

    await page.getByRole('button', { name: /Paused habits/ }).click();
    const row = page.locator('.paused-row', { hasText: 'Guitar practice' });
    await expect(row).toContainText('history kept');
    await row.getByRole('button', { name: 'Resume' }).click();
    await expect(card(page, 'Guitar practice')).toBeVisible();
  });

  test('delete a habit after confirming', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Temporary habit' });
    await openSignedIn(page, account);
    await card(page, 'Temporary habit').hover();
    await page.getByRole('button', { name: 'Delete Temporary habit' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Delete “Temporary habit”?');
    await dialog.getByRole('button', { name: 'Delete habit' }).click();
    await expect(card(page, 'Temporary habit')).toHaveCount(0);
  });

  test('a quick starter can be added in one tap', async ({ page, account }) => {
    await openSignedIn(page, account);
    const starter = page.locator('.starter-row').first();
    const name = (await starter.locator('strong').innerText()).trim();
    await starter.getByRole('button', { name: 'Add habit' }).click();
    await expect(card(page, name)).toBeVisible();
  });

  test('the "How Bluestreak works" guide can be hidden and reopened', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Anything' });
    await openSignedIn(page, account, { showTips: true });
    await expect(page.getByText('How Bluestreak works')).toBeVisible();
    await page.getByRole('button', { name: 'Hide the guide' }).click();
    await expect(page.getByText('How Bluestreak works')).toHaveCount(0);
    await page.getByRole('button', { name: 'How Bluestreak works' }).click();
    await expect(page.getByText('How Bluestreak works').first()).toBeVisible();
  });
});
