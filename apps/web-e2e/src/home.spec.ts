import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

test.describe('home page', () => {
  test('shows the title and the link to the pre-call page', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(page).toHaveTitle('Teleconsulta');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Teleconsulta' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Testar câmera e microfone' }),
    ).toBeVisible();
  });

  test('has no accessibility violations', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Teleconsulta' }),
    ).toBeVisible();

    await expectNoA11yViolations(page);
  });
});
