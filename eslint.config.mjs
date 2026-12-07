import nx from '@nx/eslint-plugin';

// Libraries that must stay framework-agnostic (no React).
const reactPackages = ['react', 'react-dom', 'react/*', 'react-dom/*'];

const eslintConfig = [
  ...nx.configs['flat/base'],
  ...nx.configs['flat/typescript'],
  ...nx.configs['flat/javascript'],
  {
    ignores: [
      '**/dist',
      '**/out-tsc',
      '**/vite.config.*.timestamp*',
      '**/vitest.config.*.timestamp*',
      '**/test-output',
    ],
  },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: true,
          allow: ['^.*/eslint(\\.base)?\\.config\\.[cm]?[jt]s$'],
          // Architecture rules from CLAUDE.md. Every constraint whose
          // sourceTag matches a project must pass.
          depConstraints: [
            // scope: which side of the system a project lives on.
            {
              sourceTag: 'scope:web',
              onlyDependOnLibsWithTags: ['scope:web', 'scope:shared'],
            },
            {
              sourceTag: 'scope:signaling',
              onlyDependOnLibsWithTags: ['scope:shared'],
            },
            {
              sourceTag: 'scope:shared',
              onlyDependOnLibsWithTags: ['scope:shared'],
            },
            {
              sourceTag: 'scope:infra',
              onlyDependOnLibsWithTags: ['scope:infra'],
            },
            // type: layers. Apps talk to the state machine, never to webrtc.
            {
              sourceTag: 'type:app',
              onlyDependOnLibsWithTags: [
                'type:state',
                'type:media',
                'type:contracts',
              ],
            },
            {
              sourceTag: 'type:e2e',
              onlyDependOnLibsWithTags: ['type:contracts'],
            },
            {
              sourceTag: 'type:state',
              onlyDependOnLibsWithTags: [
                'type:webrtc',
                'type:media',
                'type:contracts',
              ],
              bannedExternalImports: reactPackages,
            },
            {
              // Pure media logic (devices, streams, errors, audio level).
              sourceTag: 'type:media',
              onlyDependOnLibsWithTags: ['type:contracts'],
              bannedExternalImports: reactPackages,
            },
            {
              sourceTag: 'type:webrtc',
              onlyDependOnLibsWithTags: ['type:contracts'],
              bannedExternalImports: reactPackages,
            },
            {
              sourceTag: 'type:contracts',
              onlyDependOnLibsWithTags: ['type:contracts'],
              bannedExternalImports: reactPackages,
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      '**/*.ts',
      '**/*.tsx',
      '**/*.cts',
      '**/*.mts',
      '**/*.js',
      '**/*.jsx',
      '**/*.cjs',
      '**/*.mjs',
    ],
    rules: {
      // Strict TypeScript: use unknown + validation (Zod) instead of any.
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
];

export default eslintConfig;
