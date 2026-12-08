export const DEFAULT_PORT = 3000;

/**
 * Reads PORT from the environment. Railway injects PORT at runtime;
 * locally it falls back to 3000. Fails fast on invalid values instead of
 * letting Fastify bind to a surprising port.
 */
export function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_PORT;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      `Invalid PORT "${value}": expected an integer between 1 and 65535.`,
    );
  }

  return port;
}

/**
 * Production means NODE_ENV=production or running on Railway, which injects
 * RAILWAY_ENVIRONMENT_ID into every service. Railway is detected directly so
 * the startup checks (ALLOWED_ORIGINS) do not depend on whoever sets
 * NODE_ENV. NODE_ENV is deliberately not set in .railway/railway.ts: service
 * variables also reach the build, and NODE_ENV=production there would make
 * `npm ci` skip the devDependencies the build needs (nx, esbuild).
 */
export function isProductionEnvironment(
  env: Record<string, string | undefined>,
): boolean {
  const railwayEnvironmentId = env['RAILWAY_ENVIRONMENT_ID'];
  return (
    env['NODE_ENV'] === 'production' ||
    (railwayEnvironmentId !== undefined && railwayEnvironmentId.trim() !== '')
  );
}
