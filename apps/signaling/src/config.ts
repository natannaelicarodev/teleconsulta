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

export interface MeteredConfig {
  /** Subdomain of <appName>.metered.live. */
  appName: string;
  secretKey: string;
}

/**
 * Reads the Metered TURN app (ADR 0011). In production both variables are
 * required: without TURN, calls fail on 4G and corporate networks, so the
 * server refuses to start instead. Elsewhere (local, CI, E2E) a missing
 * key means no TURN: GET /ice-servers answers an empty list. One variable
 * without the other is always an error. Messages never echo a value.
 */
export function parseTurnConfig(
  env: Record<string, string | undefined>,
  { production }: { production: boolean },
): MeteredConfig | null {
  const appName = env['METERED_APP_NAME']?.trim() ?? '';
  const secretKey = env['METERED_SECRET_KEY']?.trim() ?? '';
  if (appName === '' && secretKey === '') {
    if (production) {
      throw new Error(
        'METERED_APP_NAME and METERED_SECRET_KEY are required in production.',
      );
    }
    return null;
  }
  if (appName === '' || secretKey === '') {
    throw new Error(
      'Set both METERED_APP_NAME and METERED_SECRET_KEY, or neither.',
    );
  }
  // The app name becomes the host of every Metered URL.
  if (!/^[a-z0-9-]{1,63}$/.test(appName)) {
    throw new Error('METERED_APP_NAME has unexpected characters.');
  }
  // Visible ASCII only (it is URL-encoded into the query string). Loose on
  // purpose: Metered does not document the key's format.
  if (!/^[!-~]{8,512}$/.test(secretKey)) {
    throw new Error('METERED_SECRET_KEY has an unexpected format.');
  }
  return { appName, secretKey };
}
