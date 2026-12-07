// Conventional Commits: type(scope): subject.
// Scope is optional, but when present it must be one of the project scopes.
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'scope-enum': [
      2,
      'always',
      [
        'web',
        'web-e2e',
        'signaling',
        'contracts',
        'webrtc',
        'media',
        'call-machine',
        'ci',
        'deps',
        'docs',
        'repo',
      ],
    ],
  },
};
