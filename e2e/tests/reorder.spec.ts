import { test, expect, openSignedIn } from './fixtures';

test.describe('Reorder habits', () => {
  test('arrows change the order and it is saved after a reload', async ({ page, account, api }) => {
    for (const name of ['First', 'Second', 'Third']) await api.createHabit(account, { name });
    await openSignedIn(page, account);

    await page.getByRole('button', { name: 'Reorder' }).click();
    await expect(page.getByText('Arrange your day.')).toBeVisible();
    await page.getByRole('button', { name: 'Move Third up' }).click();
    await page.getByRole('button', { name: 'Move Third up' }).click();
    await page.getByRole('button', { name: 'Save order' }).click();
    await expect(page.getByRole('status')).toContainText('New order saved.');

    await page.reload();
    await expect(page.locator('article.habit-card h3')).toHaveCount(3);
    const names = await page.locator('article.habit-card h3').allInnerTexts();
    expect(names).toEqual(['Third', 'First', 'Second']);
  });

  test('picking a time of day in reorder mode moves the habit to that section', async ({ page, account, api }) => {
    await api.createHabit(account, { name: 'Yoga' });
    await api.createHabit(account, { name: 'Water' });
    await openSignedIn(page, account);

    await page.getByRole('button', { name: 'Reorder' }).click();
    const yogaRow = page.locator('.reorder-row', { hasText: 'Yoga' });
    await yogaRow.getByLabel('Time of day').selectOption('morning');
    await expect(page.locator('.reorder-group[data-slot="morning"]')).toContainText('Yoga');
    await page.getByRole('button', { name: 'Save order' }).click();

    await expect(page.locator('.habit-group[data-slot="morning"]')).toContainText('Yoga');
    await expect(page.locator('.habit-group[data-slot="anytime"]')).toContainText('Water');
  });

  test('cancel leaves the order unchanged', async ({ page, account, api }) => {
    for (const name of ['Alpha', 'Beta']) await api.createHabit(account, { name });
    await openSignedIn(page, account);
    await page.getByRole('button', { name: 'Reorder' }).click();
    await page.getByRole('button', { name: 'Move Beta up' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    expect(await page.locator('article.habit-card h3').allInnerTexts()).toEqual(['Alpha', 'Beta']);
  });
});
