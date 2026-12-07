// Regression guard for the ESLint 10 + jsx-a11y/react override (ADR 0003).
// Lints a fixture with known violations and fails if any expected rule
// stops firing (e.g. a plugin update silently breaks under ESLint 10).
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const fixture = path.join(here, 'a11y-violations.tsx');

const expectedRules = [
  'jsx-a11y/alt-text',
  'jsx-a11y/click-events-have-key-events',
  'jsx-a11y/no-static-element-interactions',
  'jsx-a11y/label-has-associated-control',
  'react-hooks/rules-of-hooks',
  'react-hooks/exhaustive-deps',
  'react/jsx-key',
  'no-restricted-globals',
];

const eslint = new ESLint({ cwd: projectRoot, ignore: false });
const [result] = await eslint.lintFiles([fixture]);

const fatal = result.messages.filter((m) => m.fatal);
if (fatal.length > 0) {
  console.error('ESLint could not parse the fixture:', fatal);
  process.exit(1);
}

const fired = new Set(result.messages.map((m) => m.ruleId));
const missing = expectedRules.filter((rule) => !fired.has(rule));

if (missing.length > 0) {
  console.error(`Expected lint rules did NOT fire: ${missing.join(', ')}`);
  process.exit(1);
}

console.log(`OK: all ${expectedRules.length} expected rules fired.`);
