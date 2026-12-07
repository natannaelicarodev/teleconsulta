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
