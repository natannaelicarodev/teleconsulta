import { expectSpoken, saveLog, test } from './nvda';

// D7 (no camera) with real NVDA: Chromium without fake cameras. The notice
// must be announced by the status region without moving the focus.
test.afterEach(async ({ nvda }, testInfo) => {
  await saveLog(nvda, testInfo);
});

test('D7: the missing camera notice is announced', async ({ page, nvda }) => {
  await page.goto('/');
  await nvda.navigateToWebContent();

  await page.getByRole('link', { name: 'Testar câmera e microfone' }).click();

  await expectSpoken(nvda, /Nenhuma câmera encontrada/);
});
