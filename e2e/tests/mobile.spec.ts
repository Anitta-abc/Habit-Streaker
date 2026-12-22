import { test, expect, openSignedIn } from './fixtures';

// Runs only in the "mobile" project (Pixel 7 screen), selected by the @mobile tag.
test.describe('Phone layout @mobile', () => {
  test('bottom navigation works and habits can be checked in on a phone @mobile', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Drink water' });
    await openSignedIn(page, account);

    const nav = page.locator('nav.mobile-nav');
    await expect(nav).toBeVisible();
    await expect(page.locator('.sidebar')).toBeHidden();

    await page.getByRole('button', { name: 'Check in' }).click();
    await expect(page.locator('article.habit-card').getByText('Done', { exact: true })).toBeVisible();

    await nav.getByRole('button', { name: 'History' }).click();
    await expect(page.getByRole('heading', { name: 'History & Backfill' })).toBeVisible();
    await nav.getByRole('button', { name: 'Profile', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
  });
});
