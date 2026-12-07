import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

// Runs only in the chromium-media-denied project, where Chromium answers
// the permission prompt with "Block".
test.describe('pre-call page with permission denied', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/pre-chamada');
  });

  test('explains the block and how to allow access', async ({ page }) => {
    const alert = page.getByRole('alert');
    await expect(alert).toContainText(
      'Acesso à câmera e ao microfone bloqueado',
    );
    await expect(page.getByLabel('Prévia da sua câmera')).toHaveCount(0);

    // The help is a native disclosure: keyboard opens it.
    const summary = page.getByText('Como liberar a câmera e o microfone');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Chrome e Edge')).toBeVisible();

    await expect(
      page.getByRole('button', { name: 'Tentar de novo' }),
    ).toBeVisible();
  });

  test('retry keeps reporting the block', async ({ page }) => {
    await expect(page.getByRole('alert')).toBeVisible();

    await page.getByRole('button', { name: 'Tentar de novo' }).click();

    await expect(page.getByRole('alert')).toContainText(
      'Acesso à câmera e ao microfone bloqueado',
    );
  });

  test('has no accessibility violations', async ({ page }) => {
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByText('Como liberar a câmera e o microfone').click();

    await expectNoA11yViolations(page);
  });
});
