// Reads wrangler's structured output (WRANGLER_OUTPUT_FILE_DIRECTORY) and
// writes the Cloudflare Pages deploy URL to the GitHub Actions job summary.
// Replaces the GitHub Deployment that cloudflare/wrangler-action used to
// create (ADR 0005).
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const outputDir = process.argv[2];
const summaryFile = process.env.GITHUB_STEP_SUMMARY;

if (!outputDir || !summaryFile) {
  console.error(
    'Usage: GITHUB_STEP_SUMMARY=<file> node pages-deploy-summary.mjs <dir>',
  );
  process.exit(1);
}

function readEntries(dir) {
  return readdirSync(dir)
    .flatMap((file) => readFileSync(path.join(dir, file), 'utf8').split('\n'))
    .filter((line) => line.trim() !== '')
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        console.warn(`Ignoring a non-JSON line in wrangler output: ${line}`);
        return undefined;
      }
    })
    .filter((entry) => entry !== undefined);
}

let entries = [];
try {
  entries = readEntries(outputDir);
} catch (error) {
  console.warn(`Could not read wrangler output in ${outputDir}:`, error);
}

const deploy = entries.find((entry) => entry.type === 'pages-deploy-detailed');

if (!deploy?.url) {
  // The deploy itself succeeded; do not fail the job, but make it visible.
  console.log(
    '::warning::Deploy URL not found in wrangler output; see the deploy step log.',
  );
  process.exit(0);
}

const label = deploy.environment === 'production' ? 'Production' : 'Preview';
const link = (url) => `[${url}](${url})`;
const lines = [
  `### Cloudflare Pages`,
  '',
  `- **${label}:** ${link(deploy.url)}`,
];
if (deploy.alias && deploy.alias !== deploy.url) {
  lines.push(`- **Branch alias:** ${link(deploy.alias)}`);
}
appendFileSync(summaryFile, `${lines.join('\n')}\n`);
console.log(`${label}: ${deploy.url}`);
