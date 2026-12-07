import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { nvdaTest } from '@guidepup/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

/*
 * Shared setup for the real NVDA runs (section D of
 * docs/testes-manuais/etapa-1.md). NVDA on the runner speaks English, so
 * roles and states are English ("toggle button", "pressed") and the names
 * come from the app, in Portuguese. Phrases are matched by parts, not
 * whole: punctuation and spacing vary between NVDA versions.
 */

export const test = nvdaTest;
export { expect };

// Capture everything NVDA says, live region announcements included.
test.use({ nvdaStartOptions: { capture: true } });

type Nvda = Parameters<Parameters<typeof nvdaTest>[2]>[0]['nvda'];

/** Every phrase spoken so far, joined, to look for announcements. */
export async function spoken(nvda: Nvda): Promise<string> {
  return (await nvda.spokenPhraseLog()).join('\n');
}

/** Waits until NVDA has said something matching `pattern`. */
export async function expectSpoken(
  nvda: Nvda,
  pattern: RegExp,
  timeout = 15_000,
): Promise<void> {
  await expect.poll(() => spoken(nvda), { timeout }).toMatch(pattern);
}

/** Presses Tab until NVDA announces a phrase matching `pattern`. */
export async function tabTo(
  nvda: Nvda,
  pattern: RegExp,
  limit = 20,
): Promise<string> {
  for (let i = 0; i < limit; i += 1) {
    await nvda.press('Tab');
    const phrase = await nvda.lastSpokenPhrase();
    if (pattern.test(phrase)) return phrase;
  }
  throw new Error(`Tab never reached ${pattern}`);
}

/** Opens the page and puts NVDA at the top of its content. */
export async function openPreCall(page: Page, nvda: Nvda): Promise<void> {
  await page.goto('/pre-chamada');
  await expect(
    page.getByRole('heading', { name: 'Pré-chamada' }),
  ).toBeVisible();
  await nvda.navigateToWebContent();
}

/**
 * Saves the spoken phrase log as a test attachment and as JSON in
 * test-output/screen-reader/logs, which the workflow publishes as an
 * artifact and in the job summary.
 */
export async function saveLog(nvda: Nvda, testInfo: TestInfo): Promise<void> {
  const log = await nvda.spokenPhraseLog();
  const dir = join(
    dirname(testInfo.config.configFile ?? '.'),
    'test-output/screen-reader/logs',
  );
  mkdirSync(dir, { recursive: true });
  const name = `${testInfo.project.name} - ${testInfo.title}`;
  writeFileSync(
    join(dir, `${name.replace(/[^\w-]+/g, '_')}.json`),
    JSON.stringify({ name, status: testInfo.status, log }, null, 2),
  );
  await testInfo.attach('spokenPhraseLog', {
    body: JSON.stringify(log, null, 2),
    contentType: 'application/json',
  });
}
