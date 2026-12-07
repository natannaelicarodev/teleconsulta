// Runs only on staged files, so the pre-commit hook stays fast.
// ESLint finds each project's eslint.config.mjs from the file's folder.
export default {
  '*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}': [
    'eslint --fix --no-warn-ignored',
    'prettier --write',
  ],
  '*.{json,md,css,html,yml,yaml}': 'prettier --write',
};
