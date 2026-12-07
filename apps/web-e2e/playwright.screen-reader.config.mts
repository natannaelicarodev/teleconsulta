import { defineConfig, devices } from '@playwright/test';
import { getReadyUrl, workspaceRoot } from '@nx/devkit';

/*
 * Real NVDA (Windows) driven by @guidepup/playwright. Not part of the e2e
 * target or of the required checks: it is slow and depends on a desktop
 * session. Runs from .github/workflows/screen-reader.yml (manual or
 * weekly). The file name keeps it out of Nx's Playwright inference.
 */

const baseURL = getReadyUrl('http://localhost:4300');

/** Fake camera and microphone: the Windows runner has neither. */
const fakeMedia = (permission = '--use-fake-ui-for-media-stream') => [
  permission,
  '--use-fake-device-for-media-stream',
];

export default defineConfig({
  testDir: './src/screen-reader',
  testMatch: /.*\.nvda\.ts/,
  outputDir: './test-output/screen-reader/results',
  // One screen reader for the whole machine: never in parallel.
  workers: 1,
  fullyParallel: false,
  retries: 1,
  timeout: 5 * 60_000,
  reporter: [
    ['list'],
    [
      'html',
      { outputFolder: './test-output/screen-reader/report', open: 'never' },
    ],
  ],
  use: {
    baseURL,
    // NVDA reads a real window: no headless browser.
    headless: false,
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: 'npx nx run web:preview',
    url: baseURL,
    reuseExistingServer: false,
    cwd: workspaceRoot,
    timeout: 180_000,
  },
  projects: [
    {
      name: 'nvda-chrome',
      testMatch: /pre-call\.nvda\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { args: fakeMedia() },
      },
    },
    {
      name: 'nvda-chrome-media-denied',
      testMatch: /media-denied\.nvda\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: fakeMedia('--use-fake-ui-for-media-stream=deny'),
        },
      },
    },
    {
      name: 'nvda-chrome-no-camera',
      testMatch: /no-camera\.nvda\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream=device-count=0',
          ],
        },
      },
    },
  ],
});
