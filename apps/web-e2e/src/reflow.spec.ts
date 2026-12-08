import { expect, test, type Page } from '@playwright/test';
import { createConsultation, openPatient } from './lobby-helpers';

/*
 * WCAG 1.4.10 Reflow: at 320 CSS px wide (a 1280 px screen at 400% zoom)
 * nothing needs horizontal scrolling and nothing is cut off. Runs in
 * Chromium and in Firefox.
 */

test.use({ viewport: { width: 320, height: 640 } });

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
}

/** Every visible control lies fully inside the 320 px viewport. */
async function expectControlsInside(page: Page): Promise<void> {
  const outside = await page.evaluate(() =>
    [...document.querySelectorAll('button, select, a, [role="meter"], video')]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 && box.height === 0) return false; // hidden
        // Visually hidden on purpose until focused (the skip link).
        if (el.matches('.sr-only:not(:focus)')) return false;
        return box.left < 0 || box.right > document.documentElement.clientWidth;
      })
      .map((el) => el.outerHTML.slice(0, 80)),
  );
  expect(outside).toEqual([]);
}

test('home page reflows at 320 px', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await expectNoHorizontalScroll(page);
  await expectControlsInside(page);
});

test('pre-call page reflows at 320 px, with every control', async ({
  page,
}) => {
  await page.goto('/pre-chamada');
  await expect(
    page.getByRole('combobox', { name: 'Microfone em uso' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Testar microfone' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Teste de microfone ligado' }),
  ).toBeVisible();

  await expectNoHorizontalScroll(page);
  await expectControlsInside(page);
});

test('doctor and patient pages reflow at 320 px', async ({ page, browser }) => {
  const link = await createConsultation(page);
  await expectNoHorizontalScroll(page);
  await expectControlsInside(page);

  // A new context does not inherit test.use(): set the viewport again.
  const patient = await openPatient(browser);
  await patient.setViewportSize({ width: 320, height: 640 });
  await patient.goto(link);
  await expect(
    patient.getByRole('textbox', { name: 'Seu nome' }),
  ).toBeVisible();
  await expectNoHorizontalScroll(patient);
  await expectControlsInside(patient);
});
