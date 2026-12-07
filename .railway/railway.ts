/**
 * Railway infrastructure for the signaling server (ADR 0004).
 * Applied manually: `railway config plan` then `railway config apply`.
 * Railway does not read this file during deploys. See docs/deploy/railway.md.
 */
import { defineRailway, github, project, service } from 'railway/iac';

// TODO(deploy): replace with "<your-github-user>/<repo>" before the first plan.
const GITHUB_REPO = 'TODO-github-user/teleconsulta';

export default defineRailway(() => {
  if (GITHUB_REPO.startsWith('TODO')) {
    throw new Error('Set GITHUB_REPO in .railway/railway.ts first.');
  }

  const signaling = service('signaling', {
    source: github(GITHUB_REPO, {
      branch: 'main',
      // "Wait for CI": deploy only after GitHub Actions checks pass.
      checkSuites: true,
    }),
    build: {
      builder: 'RAILPACK',
      // Railpack installs dependencies (npm) before this command.
      buildCommand: 'npx nx build signaling',
      // Redeploy only when something the server depends on changes.
      watchPatterns: [
        'apps/signaling/**',
        'libs/shared/**',
        'package.json',
        'package-lock.json',
        'nx.json',
        'tsconfig.base.json',
      ],
    },
    // Output path checked against the real esbuild output.
    start: 'node apps/signaling/dist/main.js',
    healthcheck: '/health',
    env: {
      // The Nx daemon is useless in one-shot container builds.
      NX_DAEMON: 'false',
    },
  });

  return project('teleconsulta', { resources: [signaling] });
});
