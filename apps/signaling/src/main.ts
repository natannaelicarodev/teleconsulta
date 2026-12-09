#!/usr/bin/env tsx
// @nx-target-name: serve
import { parseAllowedOrigins } from './allowed-origins';
import { buildApp } from './app';
import { isProductionEnvironment, parsePort, parseTurnConfig } from './config';
import { createMeteredClient } from './ice/metered-turn';

// 0.0.0.0 is required in containers (Railway): 'localhost' would only
// accept connections from inside the container itself.
const HOST = '0.0.0.0';

async function start(): Promise<void> {
  const port = parsePort(process.env['PORT']);
  // Fails fast: in production (NODE_ENV=production or on Railway) a missing
  // ALLOWED_ORIGINS stops the server instead of silently allowing only
  // localhost.
  const production = isProductionEnvironment(process.env);
  const isAllowedOrigin = parseAllowedOrigins(process.env['ALLOWED_ORIGINS'], {
    production,
  });
  // Same rule for the Metered key (ADR 0011): required in production. No
  // credential is created at startup: the first POST /consultations does it.
  const turnConfig = parseTurnConfig(process.env, { production });
  const app = buildApp({
    logger: true,
    isAllowedOrigin,
    turn:
      turnConfig === null ? null : createMeteredClient({ config: turnConfig }),
  });

  // Graceful shutdown: Railway sends SIGTERM on redeploy; Ctrl+C sends
  // SIGINT. close() stops accepting connections and runs onClose hooks.
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    app.log.info({ signal }, 'shutting down');
    try {
      await app.close();
      process.exit(0);
    } catch (error) {
      app.log.error(error, 'error during shutdown');
      process.exit(1);
    }
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  await app.listen({ port, host: HOST });
  await emitNxReadySignal(app.server);
}

/**
 * Lets `nx serve` know the server is ready (target "readyWhen: signal").
 * Only active when Nx sets NX_READY_SIGNAL_SOCKET; no-op in production.
 */
async function emitNxReadySignal(server: unknown): Promise<void> {
  if (!process.env['NX_READY_SIGNAL_SOCKET']) {
    return;
  }
  // Function keeps the bundler from inlining this dev-only import.
  const load = new Function('s', 'return import(s)') as (
    s: string,
  ) => Promise<{ emitReadySignal(server: unknown): boolean }>;
  try {
    const readySignal = await load('@nx/js/ready-signal');
    readySignal.emitReadySignal(server);
  } catch (error) {
    console.warn('Could not emit Nx ready signal:', error);
  }
}

start().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
