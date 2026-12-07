import { expectSpoken, saveLog, test } from './nvda';

// D7 (permission denied) with real NVDA: Chrome answers the prompt with
// "Block". The error must be announced without moving the focus.
test.afterEach(async ({ nvda }, testInfo) => {
  await saveLog(nvda, testInfo);
});

test('D7: permission denied is announced by the alert region', async ({
  page,
  nvda,
}) => {
  await page.goto('/');
  await nvda.navigateToWebContent();

  await page.getByRole('link', { name: 'Testar câmera e microfone' }).click();

  await expectSpoken(nvda, /Acesso à câmera e ao microfone bloqueado/);
});
