import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

/** Label of the track the preview is actually showing. */
function cameraTrackLabel(page: Page): Promise<string | undefined> {
  return page
    .getByLabel('Prévia da sua câmera')
    .evaluate(
      (el: HTMLVideoElement) =>
        (el.srcObject as MediaStream | null)?.getVideoTracks()[0]?.label,
    );
}

function selectedText(page: Page, name: string): Promise<string | undefined> {
  return page
    .getByRole('combobox', { name })
    .evaluate(
      (el: HTMLSelectElement) =>
        el.selectedOptions[0]?.textContent ?? undefined,
    );
}

test.describe('device selection', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/pre-chamada');
    await expect(
      page.getByRole('combobox', { name: 'Câmera em uso' }),
    ).toBeVisible();
  });

  test('switches the camera and remembers it after a reload', async ({
    page,
  }) => {
    await expect.poll(() => cameraTrackLabel(page)).toBe('fake_device_0');

    await page
      .getByRole('combobox', { name: 'Câmera em uso' })
      .selectOption({ label: 'fake_device_1' });

    await expect.poll(() => cameraTrackLabel(page)).toBe('fake_device_1');

    await page.reload();
    await expect.poll(() => cameraTrackLabel(page)).toBe('fake_device_1');
    expect(await selectedText(page, 'Câmera em uso')).toBe('fake_device_1');
  });

  test('switches the microphone and remembers it after a reload', async ({
    page,
  }) => {
    const microphone = page.getByRole('combobox', { name: 'Microfone em uso' });
    await microphone.selectOption({ label: 'Fake Audio Input 2' });
    await expect
      .poll(() => selectedText(page, 'Microfone em uso'))
      .toBe('Fake Audio Input 2');

    await page.reload();
    await expect
      .poll(() => selectedText(page, 'Microfone em uso'))
      .toBe('Fake Audio Input 2');
  });

  test('switching the microphone keeps the camera track', async ({ page }) => {
    await expect.poll(() => cameraTrackLabel(page)).toBe('fake_device_0');
    const trackId = () =>
      page
        .getByLabel('Prévia da sua câmera')
        .evaluate(
          (el: HTMLVideoElement) =>
            (el.srcObject as MediaStream | null)?.getVideoTracks()[0]?.id,
        );
    const before = await trackId();

    await page
      .getByRole('combobox', { name: 'Microfone em uso' })
      .selectOption({ label: 'Fake Audio Input 1' });
    await expect
      .poll(() => selectedText(page, 'Microfone em uso'))
      .toBe('Fake Audio Input 1');

    expect(await trackId()).toBe(before);
  });

  test('has no accessibility violations with the selectors', async ({
    page,
  }) => {
    await expect(
      page.getByRole('combobox', { name: 'Microfone em uso' }),
    ).toBeVisible();

    await expectNoA11yViolations(page);
  });
});
