import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './axe';

/** Chromium's fake microphone beeps, so the meter goes above zero. */
async function expectMeterMoving(page: Page): Promise<void> {
  const meter = page.getByRole('meter', { name: 'Nível do microfone' });
  await expect(meter).toBeVisible();
  await expect
    .poll(async () => Number(await meter.getAttribute('aria-valuenow')), {
      timeout: 10_000,
    })
    .toBeGreaterThan(0);
}

interface LoopbackState {
  paused: boolean;
  track: string | undefined;
  sinkId: string;
}

function loopback(page: Page): Promise<LoopbackState> {
  return page.getByTestId('mic-loopback').evaluate((el: HTMLAudioElement) => ({
    paused: el.paused,
    track: (el.srcObject as MediaStream | null)?.getAudioTracks()[0]?.label,
    sinkId: el.sinkId,
  }));
}

const testButton = (page: Page) =>
  page.getByRole('button', { name: 'Testar microfone' });

test.describe('microphone check', () => {
  test('opened straight from the URL, the meter reacts to the microphone', async ({
    page,
  }) => {
    await page.goto('/pre-chamada');

    await expectMeterMoving(page);
  });

  test('the microphone test plays the microphone and stops', async ({
    page,
  }) => {
    await page.goto('/pre-chamada');
    await expect(
      page.getByText('Use fone de ouvido para evitar microfonia'),
    ).toBeVisible();

    await testButton(page).click();
    await expect(testButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => loopback(page)).toMatchObject({ paused: false });
    expect((await loopback(page)).track).toBeTruthy();
    await expect(
      page.getByRole('status').filter({ hasText: 'Teste de microfone ligado' }),
    ).toBeVisible();
    // The test plays a separate capture without echo cancellation, which
    // would cut the user's own voice; noise suppression and gain stay on.
    const settings = await page
      .getByTestId('mic-loopback')
      .evaluate((el: HTMLAudioElement) => {
        const track = (el.srcObject as MediaStream).getAudioTracks()[0];
        (window as unknown as { testTrack?: MediaStreamTrack }).testTrack =
          track;
        const { echoCancellation, noiseSuppression, autoGainControl } =
          track?.getSettings() ?? {};
        return { echoCancellation, noiseSuppression, autoGainControl };
      });
    expect(settings).toEqual({
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: true,
    });

    await testButton(page).click();
    await expect(testButton(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await loopback(page)).toMatchObject({
      paused: true,
      track: undefined,
    });
    // The test capture is released, not left open.
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { testTrack?: MediaStreamTrack }).testTrack
            ?.readyState,
      ),
    ).toBe('ended');
    // The call's microphone keeps working: the meter still moves.
    await expectMeterMoving(page);
  });

  test('muting stops the test and shows why it is disabled', async ({
    page,
  }) => {
    await page.goto('/pre-chamada');
    await testButton(page).click();
    await expect.poll(() => loopback(page)).toMatchObject({ paused: false });

    await page.getByRole('button', { name: 'Microfone', exact: true }).click();

    await expect(page.getByText('Microfone mudo')).toBeVisible();
    await expect(page.getByRole('meter')).toHaveCount(0);
    await expect(testButton(page)).toBeDisabled();
    await expect(testButton(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(testButton(page)).toHaveAccessibleDescription(
      'Ative o microfone para testar',
    );
    expect((await loopback(page)).paused).toBe(true);
  });

  test('switching the microphone keeps the test on, with the new one', async ({
    page,
  }) => {
    await page.goto('/pre-chamada');
    await testButton(page).click();
    await expect
      .poll(() => loopback(page))
      .toMatchObject({ paused: false, track: 'Fake Default Audio Input' });

    await page
      .getByRole('combobox', { name: 'Microfone em uso' })
      .selectOption({ label: 'Fake Audio Input 1' });

    await expect
      .poll(() => loopback(page))
      .toMatchObject({ paused: false, track: 'Fake Audio Input 1' });
  });

  test('the audio output is switched and remembered after a reload', async ({
    page,
  }) => {
    await page.goto('/pre-chamada');
    const output = page.getByRole('combobox', { name: 'Saída de áudio' });

    await output.selectOption({ label: 'Fake Audio Output 1' });
    const chosen = await output.inputValue();
    await expect.poll(async () => (await loopback(page)).sinkId).toBe(chosen);

    await page.reload();
    await expect
      .poll(async () => (await loopback(page)).sinkId)
      .toBe(await output.inputValue());
    await expect(output.locator('option:checked')).toHaveText(
      'Fake Audio Output 1',
    );
  });

  test('has no accessibility violations with the test on', async ({ page }) => {
    await page.goto('/pre-chamada');
    await testButton(page).click();
    await expect(testButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('combobox', { name: 'Saída de áudio' }),
    ).toBeVisible();

    await expectNoA11yViolations(page);
  });
});

/**
 * Headless Chromium ignores the autoplay rule: contexts always start
 * "running", even with --autoplay-policy=user-gesture-required, and
 * navigator.userActivation already reports a gesture after page.goto.
 * This script restores the rule as real browsers apply it: an
 * AudioContext created before a trusted click, key press or touch is
 * suspended, and resume() only works after one.
 */
async function enforceAutoplayRule(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let gesture = false;
    for (const type of ['click', 'keydown', 'touchend']) {
      // Window capture runs before the app's listeners on document.
      window.addEventListener(
        type,
        (event) => {
          if (event.isTrusted) gesture = true;
        },
        true,
      );
    }
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      constructor(options?: AudioContextOptions) {
        super(options);
        if (!gesture) void this.suspend();
      }

      override resume(): Promise<void> {
        return gesture ? super.resume() : Promise.resolve();
      }
    };
  });
}

test.describe('microphone check with the autoplay rule', () => {
  test.beforeEach(async ({ page }) => {
    await enforceAutoplayRule(page);
    // Straight from the URL: no click on the home page first.
    await page.goto('/pre-chamada');
  });

  test('offers "Ativar medidor de áudio" and starts the meter with it', async ({
    page,
  }) => {
    const activate = page.getByRole('button', {
      name: 'Ativar medidor de áudio',
    });
    await expect(activate).toBeVisible();
    await expect(page.getByRole('meter')).toHaveCount(0);

    await activate.click();

    await expect(activate).toHaveCount(0);
    await expectMeterMoving(page);
  });

  test('any click on the page also starts it', async ({ page }) => {
    const activate = page.getByRole('button', {
      name: 'Ativar medidor de áudio',
    });
    await expect(activate).toBeVisible();

    await page.getByRole('heading', { name: 'Pré-chamada' }).click();

    await expect(activate).toHaveCount(0);
    await expectMeterMoving(page);
  });

  test('any key press on the page also starts it', async ({ page }) => {
    const activate = page.getByRole('button', {
      name: 'Ativar medidor de áudio',
    });
    await expect(activate).toBeVisible();

    await page.keyboard.press('Tab');

    await expect(activate).toHaveCount(0);
    await expectMeterMoving(page);
  });

  test('has no accessibility violations while suspended', async ({ page }) => {
    await expect(
      page.getByRole('button', { name: 'Ativar medidor de áudio' }),
    ).toBeVisible();

    await expectNoA11yViolations(page);
  });
});
