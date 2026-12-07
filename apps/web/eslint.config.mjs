import nx from '@nx/eslint-plugin';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import baseConfig from '../../eslint.config.mjs';

// ESLint 10: Nx 24 only enables react-hooks here, because eslint-plugin-react
// and eslint-plugin-jsx-a11y do not declare ESLint 10 support yet. We enable
// them manually. See docs/adr/0003-eslint-10-com-override-jsx-a11y.md.
const jsxFiles = ['**/*.tsx', '**/*.jsx'];

const eslintConfig = [
  ...nx.configs['flat/react'],
  ...baseConfig,
  {
    // Fixtures contain intentional violations; they are linted only by
    // eslint-fixtures/verify-rules.mjs (target "lint-rules").
    ignores: ['eslint-fixtures/**'],
  },
  {
    files: jsxFiles,
    ...react.configs.flat.recommended,
    // Explicit version: 'detect' calls context.getFilename(), removed in ESLint 10.
    settings: { react: { version: '19.3' } },
  },
  { files: jsxFiles, ...react.configs.flat['jsx-runtime'] },
  { files: jsxFiles, ...jsxA11y.flatConfigs.recommended },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // Components talk to the call state machine, never to WebRTC directly.
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'RTCPeerConnection',
          message:
            'Use @teleconsulta/call-machine; WebRTC lives in libs/web/webrtc.',
        },
      ],
    },
  },
];

export default eslintConfig;
