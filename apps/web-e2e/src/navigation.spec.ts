import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

test.describe('navigation', () => {
  test('goes from home to the pre-call page and back, using the keyboard', async ({
    page,
  }) => {
    await page.goto('/');

    const toPreCall = page.getByRole('link', {
      name: 'Testar câmera e microfone',
    });
    await toPreCall.focus();
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL('/pre-chamada');
    await expect(page).toHaveTitle('Pré-chamada · Teleconsulta');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Pré-chamada' }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Voltar para o início' }).click();
    await expect(page).toHaveURL('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Teleconsulta' }),
    ).toBeVisible();
  });

  test('opens the pre-call page directly', async ({ page }) => {
    await page.goto('/pre-chamada');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Pré-chamada' }),
    ).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('shows the not-found page for an unknown path', async ({ page }) => {
    await page.goto('/nao-existe');

    await expect(page).toHaveTitle('Página não encontrada · Teleconsulta');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Página não encontrada' }),
    ).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('skip link moves focus to the main content', async ({ page }) => {
    await page.goto('/');

    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Pular para o conteúdo' });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.locator('main')).toBeFocused();
  });
});
