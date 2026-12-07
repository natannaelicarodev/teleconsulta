// Prints the NVDA spoken phrase logs (JSON files written by
// apps/web-e2e/src/screen-reader/nvda.ts) as Markdown for the job summary.
// Usage: node screen-reader-summary.mjs <logs-dir>
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const lines = ['## NVDA: spoken phrases', ''];

if (!dir || !existsSync(dir)) {
  lines.push('_No logs were written: the run stopped before any scenario._');
} else {
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort();
  for (const file of files) {
    const { name, status, log } = JSON.parse(
      readFileSync(join(dir, file), 'utf8'),
    );
    const icon = status === 'passed' ? '✅' : '❌';
    lines.push(`### ${icon} ${name} (${status})`, '');
    lines.push('| # | Phrase |', '| - | ------ |');
    log.forEach((phrase, index) => {
      // Keep the table intact: pipes and line breaks are escaped.
      const cell = String(phrase).replaceAll('|', '\\|').replace(/\s+/g, ' ');
      lines.push(`| ${index + 1} | ${cell} |`);
    });
    lines.push('');
  }
}

process.stdout.write(`${lines.join('\n')}\n`);
