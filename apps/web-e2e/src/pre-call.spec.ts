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
      page.getByRole('button', {
        name: 'Microfone',
        exact: true,
        pressed: true,
      }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('turns the camera off and on from the keyboard', async ({ page }) => {
    await expectPlaying(page.getByLabel('Prévia da sua câmera'));
    await page.evaluate(() =>
      Object.assign(window, { __video: document.querySelector('video') }),
    );

    const camera = page.getByRole('button', { name: 'Câmera' });
    await camera.focus();
    await page.keyboard.press('Enter');

    await expect(camera).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('Câmera desligada')).toBeVisible();
    await expect(page.getByLabel('Prévia da sua câmera')).toBeHidden();

    await page.keyboard.press('Enter');

    await expect(camera).toHaveAttribute('aria-pressed', 'true');
    await expectPlaying(page.getByLabel('Prévia da sua câmera'));
    // Same element: off and on never remount the <video>.
    expect(
      await page.evaluate(
        () =>
          document.querySelector('video') ===
          (window as unknown as { __video: Element }).__video,
      ),
    ).toBe(true);
  });

  test('muting the microphone does not reload the camera preview', async ({
    page,
  }) => {
    const video = page.getByLabel('Prévia da sua câmera');
    await expectPlaying(video);

    // Keep references in the page: the <video> element, its srcObject and
    // its track, and count events that mean the element reloaded.
    await video.evaluate((el: HTMLVideoElement) => {
      const stream = el.srcObject as MediaStream;
      const probe = {
        element: el,
        srcObject: stream,
        trackId: stream.getVideoTracks()[0]?.id,
        reloads: [] as string[],
      };
      for (const type of ['emptied', 'loadstart', 'abort']) {
        el.addEventListener(type, () => probe.reloads.push(type));
      }
      Object.assign(window, { __previewProbe: probe });
      // Mute must not open or close the audio device: no getUserMedia.
      const original = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices,
      );
      let getUserMediaCalls = 0;
      navigator.mediaDevices.getUserMedia = (constraints) => {
        getUserMediaCalls += 1;
        return original(constraints);
      };
      Object.assign(window, {
        __getUserMediaCalls: () => getUserMediaCalls,
      });
    });

    const unchanged = () =>
      page.evaluate(() => {
        const probe = (
          window as unknown as {
            __previewProbe: {
              element: HTMLVideoElement;
              srcObject: MediaStream;
              trackId: string | undefined;
              reloads: string[];
            };
          }
        ).__previewProbe;
        const current = document.querySelector('video');
        return {
          sameElement: current === probe.element,
          sameSrcObject: current?.srcObject === probe.srcObject,
          sameTrack:
            (current?.srcObject as MediaStream | null)?.getVideoTracks()[0]
              ?.id === probe.trackId,
          reloads: probe.reloads,
        };
      });
    const expected = {
      sameElement: true,
      sameSrcObject: true,
      sameTrack: true,
      reloads: [],
    };

    const microphone = page.getByRole('button', {
      name: 'Microfone',
      exact: true,
    });
    await microphone.click();
    await expect(microphone).toHaveAttribute('aria-pressed', 'false');
    expect(await unchanged()).toEqual(expected);

    await microphone.click();
    await expect(microphone).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByText('Pedindo acesso aos dispositivos…'),
    ).toHaveCount(0);
    expect(await unchanged()).toEqual(expected);
    await expectPlaying(video);
    expect(
      await page.evaluate(() =>
        (
          window as unknown as { __getUserMediaCalls: () => number }
        ).__getUserMediaCalls(),
      ),
    ).toBe(0);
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
    await page.getByRole('button', { name: 'Microfone', exact: true }).click();
    await expect(page.getByText('Câmera desligada')).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'Microfone',
        exact: true,
        pressed: false,
      }),
    ).toBeVisible();

    await expectNoA11yViolations(page);
  });
});
