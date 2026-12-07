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
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  webServer: {
    // web:preview dependsOn web:build, so tests always run against a fresh
    // production build, not the dev server.
    command: 'npx nx run web:preview',
    url: getReadyUrl('http://localhost:4300'),
    reuseExistingServer: !isCI,
    cwd: workspaceRoot,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
