import Fastify from 'fastify';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { healthRoutes } from './http/health';

/**
 * Builds the server without listening, so tests can use app.inject()
 * and exercise routes without opening a real port.
 */
export function buildApp(options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify(options);
  app.register(healthRoutes);
  return app;
}
