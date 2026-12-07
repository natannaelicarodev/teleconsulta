// Checks that the E2E container image matches the installed Playwright,
// and prints the image reference for the workflow.
//
// The browsers inside the image are built for one Playwright version.
// A different @playwright/test would look for browsers that are not there
// (or behave differently), so the versions must be identical.
//
// Usage: node .github/scripts/check-playwright-image.mjs
// Writes `image=<ref>` to $GITHUB_OUTPUT when set.
import { appendFileSync, readFileSync } from 'node:fs';

const DOCKERFILE = 'apps/web-e2e/Dockerfile';
const FROM_LINE =
  /^FROM\s+(mcr\.microsoft\.com\/playwright:v(\d+\.\d+\.\d+)-[a-z]+@sha256:[0-9a-f]{64})\s*$/m;

function fail(message) {
  console.error(`::error file=${DOCKERFILE}::${message}`);
  process.exit(1);
}

const match = readFileSync(DOCKERFILE, 'utf8').match(FROM_LINE);
if (!match) {
  fail(
    'Expected "FROM mcr.microsoft.com/playwright:v<x.y.z>-<distro>@sha256:<digest>" (tag and digest).',
  );
}
const [, image, imageVersion] = match;

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const installed = {
  '@playwright/test': lock.packages?.['node_modules/@playwright/test']?.version,
  'playwright-core': lock.packages?.['node_modules/playwright-core']?.version,
};
const declared = JSON.parse(readFileSync('package.json', 'utf8'))
  .devDependencies?.['@playwright/test'];

const mismatches = Object.entries(installed)
  .filter(([, version]) => version !== imageVersion)
  .map(([name, version]) => `${name} ${version ?? '(missing)'}`);
if (declared !== imageVersion) {
  mismatches.push(`package.json declares @playwright/test ${declared}`);
}
if (mismatches.length > 0) {
  fail(
    `Image is Playwright ${imageVersion}, but ${mismatches.join(', ')}. ` +
      'Update @playwright/test (exact) and the image together.',
  );
}

console.log(`OK: Playwright ${imageVersion} in package-lock.json and ${image}`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `image=${image}\n`);
}
