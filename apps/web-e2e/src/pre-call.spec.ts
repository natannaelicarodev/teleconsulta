import { expect, test, type Locator } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

/** The fake camera is playing real frames, not just attached. */
async function expectPlaying(video: Locator): Promise<void> {
  await expect
    .poll(() =>
      video.evaluate(
        (el: HTMLVideoElement) => el.readyState >= 2 && el.videoWidth > 0,
      ),
    )
    .toBe(true);
}

test.describe('pre-call page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/pre-chamada');
  });

  test('shows the camera preview with both devices on', async ({ page }) => {
    const video = page.getByLabel('Prévia da sua câmera');
    await expect(video).toBeVisible();
    await expectPlaying(video);

    await expect(
      page.getByRole('button', { name: 'Câmera', pressed: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Microfone', pressed: true }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('turns the camera off and on from the keyboard', async ({ page }) => {
    await expectPlaying(page.getByLabel('Prévia da sua câmera'));

    const camera = page.getByRole('button', { name: 'Câmera' });
    await camera.focus();
    await page.keyboard.press('Enter');

    await expect(camera).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('Câmera desligada')).toBeVisible();
    await expect(page.getByLabel('Prévia da sua câmera')).toHaveCount(0);

    await page.keyboard.press('Enter');

    await expect(camera).toHaveAttribute('aria-pressed', 'true');
    await expectPlaying(page.getByLabel('Prévia da sua câmera'));
  });

  test('turns the microphone off without touching the camera', async ({
    page,
  }) => {
    const microphone = page.getByRole('button', { name: 'Microfone' });
    await microphone.click();

    await expect(microphone).toHaveAttribute('aria-pressed', 'false');
    await expectPlaying(page.getByLabel('Prévia da sua câmera'));
  });

  test('has no accessibility violations with the preview on', async ({
    page,
  }) => {
    await expectPlaying(page.getByLabel('Prévia da sua câmera'));

    await expectNoA11yViolations(page);
  });

  test('has no accessibility violations with both devices off', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Câmera' }).click();
    await page.getByRole('button', { name: 'Microfone' }).click();
    await expect(page.getByText('Câmera desligada')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Microfone', pressed: false }),
    ).toBeVisible();

    await expectNoA11yViolations(page);
  });
});
