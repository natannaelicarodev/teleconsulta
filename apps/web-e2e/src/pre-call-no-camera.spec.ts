import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

// Runs only in the chromium-no-camera project: microphones, no camera.
test.describe('pre-call page without a camera', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/pre-chamada');
  });

  test('goes on with the microphone and explains, without an error', async ({
    page,
  }) => {
    await expect(
      page.getByRole('status').filter({
        hasText:
          'Nenhuma câmera encontrada — você pode seguir só com o microfone.',
      }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Câmera', pressed: false }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', {
        name: 'Microfone',
        exact: true,
        pressed: true,
      }),
    ).toBeEnabled();
    await expect(page.getByLabel('Prévia da sua câmera')).toBeHidden();
  });

  test('has no accessibility violations', async ({ page }) => {
    await expect(
      page.getByRole('status').filter({ hasText: 'Nenhuma câmera encontrada' }),
    ).toBeVisible();

    await expectNoA11yViolations(page);
  });
});
