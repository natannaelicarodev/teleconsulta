import { expectSpoken, openPreCallWithNvda, saveLog, test } from './nvda';

// D7 (no camera) with real NVDA: Chromium without fake cameras. The notice
// must be announced by the status region without moving the focus.
test.afterEach(async ({ nvda }, testInfo) => {
  await saveLog(nvda, testInfo);
});

test('D7: the missing camera notice is announced', async ({ page, nvda }) => {
  await openPreCallWithNvda(page, nvda);

  await expectSpoken(nvda, /Nenhuma câmera encontrada/);
});
