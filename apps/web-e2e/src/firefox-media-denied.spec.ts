import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

// Runs only in the firefox-media-denied project, where Firefox blocks the
// camera and the microphone by default (A10 in Firefox).
test.describe('pre-call page in Firefox with permission denied', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/pre-chamada');
  });

  test('A10: explains the block and offers a retry', async ({ page }) => {
    await expect(page.getByRole('alert')).toContainText(
      'Acesso à câmera e ao microfone bloqueado',
    );
    await expect(page.getByLabel('Prévia da sua câmera')).toBeHidden();

    await page.getByRole('button', { name: 'Tentar de novo' }).click();

    await expect(page.getByRole('alert')).toContainText(
      'Acesso à câmera e ao microfone bloqueado',
    );
  });

  test('has no accessibility violations', async ({ page }) => {
    await expect(page.getByRole('alert')).toContainText('bloqueado');
    await page.getByText('Como liberar a câmera e o microfone').click();

    await expectNoA11yViolations(page);
  });
});
