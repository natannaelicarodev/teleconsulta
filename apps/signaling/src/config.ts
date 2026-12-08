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

export interface TurnConfig {
  keyId: string;
  apiToken: string;
}

/**
 * Reads the Cloudflare Realtime TURN key (ADR 0011). In production both
 * variables are required: without them calls would fail on 4G and
 * corporate networks, so the server refuses to start instead. Elsewhere
 * (local, CI, E2E) a missing key means no TURN: GET /ice-servers answers an
 * empty list. One variable without the other is always an error.
 */
export function parseTurnConfig(
  env: Record<string, string | undefined>,
  { production }: { production: boolean },
): TurnConfig | null {
  const keyId = env['CLOUDFLARE_TURN_KEY_ID']?.trim() ?? '';
  const apiToken = env['CLOUDFLARE_TURN_API_TOKEN']?.trim() ?? '';
  if (keyId === '' && apiToken === '') {
    if (production) {
      throw new Error(
        'CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_API_TOKEN are required in production.',
      );
    }
    return null;
  }
  if (keyId === '' || apiToken === '') {
    throw new Error(
      'Set both CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_API_TOKEN, or neither.',
    );
  }
  // The key id goes into the Cloudflare URL path.
  if (!/^[A-Za-z0-9_-]+$/.test(keyId)) {
    throw new Error('CLOUDFLARE_TURN_KEY_ID has unexpected characters.');
  }
  return { keyId, apiToken };
}
