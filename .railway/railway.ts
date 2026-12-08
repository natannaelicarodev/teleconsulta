/**
 * Railway infrastructure for the signaling server (ADR 0004).
 * Applied manually: `railway config plan` then `railway config apply`.
 * Railway does not read this file during deploys. See docs/deploy/railway.md.
 */
import { defineRailway, github, preserve, project, service } from 'railway/iac';

const GITHUB_REPO = 'natannaelicarodev/teleconsulta';

export default defineRailway(() => {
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
        // Railpack reads the Node version from .nvmrc; npm ci reads .npmrc.
        '.nvmrc',
        '.npmrc',
      ],
    },
    // Output path checked against the real esbuild output.
    start: 'node apps/signaling/dist/main.js',
    healthcheck: '/health',
    deploy: {
      // Railway Free plan is serverless: the service sleeps when idle.
      // The front handles "acordando o servidor" with retries (Etapa 2).
      sleepApplication: true,
    },
    env: {
      // The Nx daemon is useless in one-shot container builds.
      NX_DAEMON: 'false',
      // No NODE_ENV here: service variables also reach the build, and
      // NODE_ENV=production would make `npm ci` skip the devDependencies the
      // build needs (nx, esbuild). The server detects Railway by
      // RAILWAY_ENVIRONMENT_ID (apps/signaling/src/config.ts).
      // Front ends allowed to call the API and open a Socket.IO connection:
      // production and the Pages previews (one label, e.g. the branch name).
      ALLOWED_ORIGINS:
        'https://teleconsulta-8cv.pages.dev,https://*.teleconsulta-8cv.pages.dev',
      // Cloudflare Realtime TURN key (ADR 0011). Secrets: the values are set
      // by hand in the Railway dashboard and never live in this repository;
      // preserve() keeps whatever Railway holds (the plan shows no value).
      // Without them the server refuses to start in production.
      CLOUDFLARE_TURN_KEY_ID: preserve(),
      CLOUDFLARE_TURN_API_TOKEN: preserve(),
    },
  });

  return project('teleconsulta', { resources: [signaling] });
});
