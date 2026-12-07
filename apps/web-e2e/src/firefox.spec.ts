import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

/*
 * Firefox part of docs/testes-manuais/etapa-1.md (sections A and B), with
 * Firefox's fake media: one camera, one microphone (a tone) and no
 * permission prompt. Runs only in the `firefox` project.
 */

async function expectPlaying(video: Locator): Promise<void> {
  await expect
    .poll(() =>
      video.evaluate(
        (el: HTMLVideoElement) => el.readyState >= 2 && el.videoWidth > 0,
      ),
    )
    .toBe(true);
}

async function expectMeterMoving(page: Page): Promise<void> {
  const meter = page.getByRole('meter', { name: 'Nível do microfone' });
  await expect(meter).toBeVisible();
  await expect
    .poll(async () => Number(await meter.getAttribute('aria-valuenow')), {
      timeout: 10_000,
    })
    .toBeGreaterThan(0);
}

const testButton = (page: Page) =>
  page.getByRole('button', { name: 'Testar microfone' });

const loopbackTrack = (page: Page) =>
  page.getByTestId('mic-loopback').evaluate((el: HTMLAudioElement) => {
    const track = (el.srcObject as MediaStream | null)?.getAudioTracks()[0];
    return {
      paused: el.paused,
      label: track?.label,
      echoCancellation: track?.getSettings().echoCancellation,
    };
  });

test.describe('pre-call page in Firefox', () => {
  test.beforeEach(async ({ page }) => {
    // Straight from the URL: no click before the page loads (A9).
    await page.goto('/pre-chamada');
  });

  test('A1: preview and selectors', async ({ page }) => {
    await expectPlaying(page.getByLabel('Prévia da sua câmera'));
    await expect(
      page.getByRole('button', { name: 'Câmera', pressed: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('combobox', { name: 'Câmera em uso' }),
    ).toBeVisible();
    await expect(
      page.getByRole('combobox', { name: 'Microfone em uso' }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toBeEmpty();
  });

  test('A9: the meter moves when the page is opened from the URL', async ({
    page,
  }) => {
    // Same signal as B3: the output selector appears only when Firefox
    // lists an output, which it does once the capture has started.
    await expect(
      page.getByRole('combobox', { name: 'Microfone em uso' }),
    ).toBeVisible();
    const outputs = page.getByRole('combobox', { name: 'Saída de áudio' });
    // Without a sound card (the CI container) Firefox's AudioContext never
    // starts, even after a gesture, so there is nothing to measure. The
    // meter is covered by the Chromium E2E and the unit tests.
    // eslint-disable-next-line playwright/no-skipped-test -- skipped only where the environment has no audio output device
    test.skip(
      (await outputs.count()) === 0,
      'No audio output in this environment: AudioContext cannot start.',
    );
    await expectMeterMoving(page);
  });

  test('A2: camera off and on keeps the same video element', async ({
    page,
  }) => {
    const video = page.getByLabel('Prévia da sua câmera');
    await expectPlaying(video);
    await video.evaluate((el) => Object.assign(window, { __video: el }));
    const camera = page.getByRole('button', { name: 'Câmera', exact: true });

    await camera.click();
    await expect(page.getByText('Câmera desligada')).toBeVisible();
    await camera.click();

    await expectPlaying(video);
    expect(
      await page.evaluate(
        () =>
          document.querySelector('video') ===
          (window as unknown as { __video: Element }).__video,
      ),
    ).toBe(true);
  });

  test('A3: muting does not reload the camera preview', async ({ page }) => {
    const video = page.getByLabel('Prévia da sua câmera');
    await expectPlaying(video);
    await video.evaluate((el: HTMLVideoElement) => {
      const reloads: string[] = [];
      for (const type of ['emptied', 'loadstart', 'abort']) {
        el.addEventListener(type, () => reloads.push(type));
      }
      Object.assign(window, {
        __probe: { srcObject: el.srcObject, reloads },
      });
    });
    const microphone = page.getByRole('button', {
      name: 'Microfone',
      exact: true,
    });

    for (let i = 0; i < 3; i += 1) {
      await microphone.click();
      await expect(page.getByText('Microfone mudo')).toBeVisible();
      await microphone.click();
      await expect(page.getByText('Microfone mudo')).toBeHidden();
    }

    expect(
      await video.evaluate((el: HTMLVideoElement) => {
        const probe = (
          window as unknown as {
            __probe: { srcObject: MediaProvider; reloads: string[] };
          }
        ).__probe;
        return {
          same: el.srcObject === probe.srcObject,
          ...probe,
          srcObject: 0,
        };
      }),
    ).toMatchObject({ same: true, reloads: [] });
  });

  test('A6/B4/B6: the microphone test plays without echo cancellation and releases its capture', async ({
    page,
  }) => {
    await testButton(page).click();
    await expect(testButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => loopbackTrack(page))
      .toMatchObject({ paused: false, echoCancellation: false });
    await page.getByTestId('mic-loopback').evaluate((el: HTMLAudioElement) =>
      Object.assign(window, {
        __testTrack: (el.srcObject as MediaStream).getAudioTracks()[0],
      }),
    );

    await testButton(page).click();

    await expect(testButton(page)).toHaveAttribute('aria-pressed', 'false');
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __testTrack: MediaStreamTrack }).__testTrack
            .readyState,
      ),
    ).toBe('ended');
  });

  test('A7: muting stops the microphone test and says why', async ({
    page,
  }) => {
    await testButton(page).click();
    await expect
      .poll(() => loopbackTrack(page))
      .toMatchObject({
        paused: false,
      });

    await page.getByRole('button', { name: 'Microfone', exact: true }).click();

    await expect(testButton(page)).toBeDisabled();
    await expect(testButton(page)).toHaveAccessibleDescription(
      'Ative o microfone para testar',
    );
    expect((await loopbackTrack(page)).paused).toBe(true);
  });

  test('B3/A8: the output selector works where it is offered, never an error', async ({
    page,
  }) => {
    await expect(
      page.getByRole('combobox', { name: 'Microfone em uso' }),
    ).toBeVisible();
    const output = page.getByRole('combobox', { name: 'Saída de áudio' });
    await expect(page.getByRole('alert')).toBeEmpty();

    // Firefox lists outputs only in some setups (the CI container has no
    // sound card): both are acceptable, as long as nothing breaks.
    // eslint-disable-next-line playwright/no-skipped-test -- skipped only where the environment lists no output, which B3 accepts
    test.skip(
      (await output.count()) === 0,
      'No audio output listed in this environment (B3: acceptable).',
    );
    const last = output.locator('option:not([disabled])').last();
    const id = await last.getAttribute('value');
    await output.selectOption(id ?? '');
    await expect
      .poll(() =>
        page
          .getByTestId('mic-loopback')
          .evaluate((el: HTMLAudioElement) => el.sinkId),
      )
      .toBe(id);
  });

  test('has no accessibility violations with the test on', async ({ page }) => {
    await testButton(page).click();
    await expect(testButton(page)).toHaveAttribute('aria-pressed', 'true');

    await expectNoA11yViolations(page);
  });
});
