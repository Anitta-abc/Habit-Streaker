import { test, expect, uniqueEmail, PASSWORD, openSignedIn } from './fixtures';

test.describe('Sign up, sign in and sessions', () => {
  test('a new user can create an account and lands on the dashboard', async ({ page, api }) => {
    const email = uniqueEmail('signup');
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByLabel('Full name').fill('Robin Tester');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel(/^Password/).fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();

    try {
      await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Robin!/ })).toBeVisible();
      await expect(page.getByText('Add your first habit below to get started.')).toBeVisible();
    } finally {
      // Clean up the account created through the UI.
      const login = await api.call('POST', '/auth/login', undefined, { email, password: PASSWORD });
      if (login.status === 200) await api.deleteAccount({ id: login.body.user.id, token: login.body.token });
    }
  });

  test('an existing user can sign in and sign out', async ({ page, account }) => {
    await page.goto('/');
    await page.getByLabel('Email address').fill(account.email);
    await page.getByLabel(/^Password/).fill(account.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('status')).toContainText('Welcome back');

    await page.locator('.sidebar').getByRole('button', { name: 'Logout' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('a wrong password shows a clear error and stays on the sign-in page', async ({ page, account }) => {
    await page.goto('/');
    await page.getByLabel('Email address').fill(account.email);
    await page.getByLabel(/^Password/).fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.locator('.banner.err')).toHaveText('Invalid credentials.');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('the password can be shown and hidden', async ({ page }) => {
    await page.goto('/');
    const field = page.getByLabel(/^Password/);
    await field.fill('peekaboo');
    await expect(field).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(field).toHaveAttribute('type', 'text');
  });

  test('an expired or invalid session sends the user back to sign in with a message', async ({ page, account }) => {
    // Start on the sign-in page (nothing loaded yet), plant a saved user with a bad token, then open the app.
    await page.goto('/');
    await page.evaluate((user) => {
      localStorage.setItem('habit-tracker-user', JSON.stringify(user));
      localStorage.setItem('habit-tracker-token', 'not-a-real-token');
    }, account.user);
    await page.reload();
    await expect(page.getByText('Your session expired. Please sign in again.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });
});
