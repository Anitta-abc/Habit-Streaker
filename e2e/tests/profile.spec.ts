import { test, expect, openSignedIn, PASSWORD } from './fixtures';

test.describe('Profile & settings', () => {
  test('update the display name', async ({ page, account }) => {
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'Profile', exact: true }).click();
    await page.getByLabel('Full name').fill('Renamed Tester');
    await page.locator('form', { hasText: 'Profile information' }).getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('status')).toContainText('Profile saved');
    await expect(page.locator('.sidebar')).toContainText('Renamed Tester');
  });

  test('dark mode can be switched on and is remembered', async ({ page, account }) => {
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveClass(/dark-theme/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark-theme/);
    await page.locator('.sidebar').getByRole('button', { name: 'Light' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark-theme/);
  });

  test('change password (wrong current password is rejected)', async ({ page, account, api }) => {
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'Profile', exact: true }).click();
    const form = page.locator('form', { hasText: 'Change password' });
    await form.getByLabel('Current password', { exact: true }).fill('wrong-one');
    await form.getByLabel('New password', { exact: true }).fill('new-Secret2');
    await form.getByLabel('Confirm new password').fill('new-Secret2');
    await form.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByRole('status')).toContainText('Current password is incorrect.');

    await form.getByLabel('Current password', { exact: true }).fill(PASSWORD);
    await form.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByRole('status')).toContainText('Password updated.');
    expect((await api.call('POST', '/auth/login', undefined, { email: account.email, password: 'new-Secret2' })).status).toBe(200);
  });

  test('"Download my history" on the profile page saves a CSV', async ({ page, account, api }) => {
    const habit = await api.createHabit(account, { name: 'Read' });
    await api.call('POST', '/habits/checkin', account.token, { habitId: habit._id });
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'Profile', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download my history (CSV)' }).click();
    expect((await download).suggestedFilename()).toContain('bluestreak-history');
  });

  test('delete the account permanently', async ({ page, account, api }) => {
    await openSignedIn(page, account);
    await page.locator('.sidebar').getByRole('button', { name: 'Profile', exact: true }).click();
    await page.getByRole('button', { name: 'Delete account' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Yes, delete account' }).click();
    await expect(page.getByText('Your account and all its data were deleted.')).toBeVisible();
    expect((await api.call('GET', '/me', account.token)).status).toBe(401);
  });
});
