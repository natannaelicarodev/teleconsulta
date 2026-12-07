import {
  expect,
  expectSpoken,
  openPreCall,
  saveLog,
  spoken,
  tabTo,
  test,
} from './nvda';

// Section D (D1–D6, D8) with real NVDA and Chrome on Windows.
test.describe('pre-call page with NVDA', () => {
  test.afterEach(async ({ nvda }, testInfo) => {
    await saveLog(nvda, testInfo);
  });

  test('D1/D2: toggle buttons keep their name and announce the state', async ({
    page,
    nvda,
  }) => {
    await openPreCall(page, nvda);

    const camera = await tabTo(nvda, /Câmera/);
    expect(camera).toMatch(/Câmera.*toggle button.*pressed/i);
    expect(camera).not.toMatch(/not pressed/i);

    await nvda.press('Space');
    await expectSpoken(nvda, /not pressed/i);

    const microphone = await tabTo(nvda, /Microfone/);
    expect(microphone).toMatch(/Microfone.*toggle button.*pressed/i);
  });

  test('D3: device selectors are announced with their labels', async ({
    page,
    nvda,
  }) => {
    await openPreCall(page, nvda);
    await expect(
      page.getByRole('combobox', { name: 'Microfone em uso' }),
    ).toBeVisible();

    expect(await tabTo(nvda, /Câmera em uso/)).toMatch(/combo ?box/i);
    expect(await tabTo(nvda, /Microfone em uso/)).toMatch(/combo ?box/i);
  });

  test('D4: the meter is read on demand and never announced by itself', async ({
    page,
    nvda,
  }) => {
    await openPreCall(page, nvda);
    await expect(page.getByRole('meter')).toBeVisible();

    await nvda.navigateNextUntil(/Nível do microfone/, {
      maxNavigationAttempts: 60,
    });
    expect(await nvda.lastSpokenPhrase()).toMatch(/Nível do microfone/);

    // Count the meter's value changes (state, not a fixed wait).
    await nvda.clearSpokenPhraseLog();
    await page.getByRole('meter').evaluate((meter) => {
      const probe = { changes: 0 };
      new MutationObserver(() => {
        probe.changes += 1;
      }).observe(meter, { attributeFilter: ['aria-valuenow'] });
      Object.assign(window, { __meterProbe: probe });
    });

    // 8 changes of aria-valuenow (about 2 s at 4 Hz): none is spoken.
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as unknown as { __meterProbe: { changes: number } })
                .__meterProbe.changes,
          ),
        { timeout: 20_000 },
      )
      .toBeGreaterThanOrEqual(8);
    expect(await spoken(nvda)).not.toMatch(/Nível do microfone|de 10/);
  });

  test('D5: turning the microphone test on is announced', async ({
    page,
    nvda,
  }) => {
    await openPreCall(page, nvda);

    await tabTo(nvda, /Testar microfone/);
    await nvda.press('Space');

    await expectSpoken(nvda, /Teste de microfone ligado/);
  });

  test('D6: muted, the test button is unavailable and says why', async ({
    page,
    nvda,
  }) => {
    await openPreCall(page, nvda);
    await tabTo(nvda, /Microfone.*toggle button/i);
    await nvda.press('Space');
    await expect(page.getByText('Microfone mudo')).toBeVisible();
    // A disabled button cannot take focus: read it in browse mode.
    await nvda.perform(nvda.keyboardCommands.exitFocusMode);

    await nvda.navigateNextUntil(/Testar microfone/, {
      maxNavigationAttempts: 40,
    });
    const button = await nvda.lastSpokenPhrase();
    expect(button).toMatch(/unavailable/i);
    // The hint is read as the button's description or as the next item.
    await nvda.next();
    expect(`${button}
${await nvda.lastSpokenPhrase()}`).toMatch(/Ative o microfone para testar/);
  });

  test('D8: the device request is announced', async ({ page, nvda }) => {
    // Start on the home page so NVDA is already in the document when the
    // pre-call page mounts its status region.
    await page.goto('/');
    await nvda.navigateToWebContent();

    await page.getByRole('link', { name: 'Testar câmera e microfone' }).click();

    await expectSpoken(nvda, /Pedindo acesso aos dispositivos/);
  });
});
