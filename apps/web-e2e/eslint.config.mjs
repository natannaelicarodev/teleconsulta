import playwright from 'eslint-plugin-playwright';
import baseConfig from '../../eslint.config.mjs';

const eslintConfig = [
  playwright.configs['flat/recommended'],
  ...baseConfig,
  {
    files: ['**/*.ts', '**/*.js'],
    rules: {
      // Helpers in src/ that assert with expect().
      'playwright/expect-expect': [
        'error',
        {
          assertFunctionNames: [
            'expectPlaying',
            'expectNoA11yViolations',
            'expectMeterMoving',
            'expectSpoken',
          ],
        },
      ],
    },
  },
];

export default eslintConfig;
