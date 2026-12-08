import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';
import { getReadyUrl, workspaceRoot } from '@nx/devkit';

const isCI = !!process.env['CI'];

// BASE_URL lets the same suite run against a deployed preview.
// getReadyUrl follows the port the preview server actually reported.
const baseURL = process.env['BASE_URL'] || getReadyUrl('http://localhost:4300');

export default defineConfig({
  // Preset: html report in test-output/playwright/report, forbidOnly on CI.
  ...nxE2EPreset(import.meta.dirname, { testDir: './src' }),
  retries: isCI ? 2 : 0,
  // Locally, at most 3 workers: 6 parallel Firefox instances (the default on
  // a 12-core machine) reached 97% of the Windows commit limit. CI keeps the
  // Playwright default.
  workers: isCI ? undefined : 3,
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  webServer: [
    {
      // web:preview dependsOn web:build, so tests always run against a fresh
      // production build, not the dev server. Without VITE_SIGNALING_URL the
      // build talks to http://localhost:3000, the server below.
      command: 'npx nx run web:preview',
      url: getReadyUrl('http://localhost:4300'),
      reuseExistingServer: !isCI,
      cwd: workspaceRoot,
      timeout: 120_000,
    },
    {
      // The signaling bundle, the same artifact Railway runs. Its default
      // ALLOWED_ORIGINS (development) accepts the preview on port 4300.
      // Locally, an already running `nx serve signaling` is reused.
      command: 'npx nx run signaling:build && node apps/signaling/dist/main.js',
      url: 'http://localhost:3000/health',
      reuseExistingServer: !isCI,
      cwd: workspaceRoot,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: 'chromium',
      // Real NVDA tests (*.nvda.ts) have their own config and never match
      // the default *.spec.ts pattern.
      testIgnore: /media-denied|no-camera|firefox/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          // Two fake cameras (fake_device_0 and fake_device_1, test
          // patterns), three fake microphones (beep), and the permission
          // prompt granted automatically.
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream=device-count=2',
          ],
        },
      },
    },
    {
      // Microphones but no camera: device-count applies to cameras only.
      name: 'chromium-no-camera',
      testMatch: /pre-call-no-camera\.spec\.ts/,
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
    {
      // Separate browser: the permission prompt is answered "Block", so
      // getUserMedia rejects with a real NotAllowedError.
      name: 'chromium-media-denied',
      testMatch: /pre-call-media-denied\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: [
            '--use-fake-ui-for-media-stream=deny',
            '--use-fake-device-for-media-stream',
          ],
        },
      },
    },
    {
      // Firefox fake media: one camera ("Default Video Device"), one
      // microphone (a tone, without audio processing) and no prompt.
      name: 'firefox',
      testMatch: /(firefox|reflow)\.spec\.ts/,
      use: {
        ...devices['Desktop Firefox'],
        launchOptions: {
          firefoxUserPrefs: {
            'media.navigator.streams.fake': true,
            'media.navigator.permission.disabled': true,
          },
        },
      },
    },
    {
      // Camera and microphone blocked by default: a real NotAllowedError.
      name: 'firefox-media-denied',
      testMatch: /firefox-media-denied\.spec\.ts/,
      use: {
        ...devices['Desktop Firefox'],
        launchOptions: {
          firefoxUserPrefs: {
            'media.navigator.streams.fake': true,
            'media.navigator.permission.disabled': false,
            'permissions.default.camera': 2,
            'permissions.default.microphone': 2,
          },
        },
      },
    },
  ],
});
