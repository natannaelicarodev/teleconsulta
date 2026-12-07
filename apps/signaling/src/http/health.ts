import { HEALTH_STATUS_OK, type HealthResponse } from '@teleconsulta/contracts';
import type { FastifyInstance } from 'fastify';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  // Used by Railway's healthcheck and by the front to wake the server up.
  app.get('/health', async (): Promise<HealthResponse> => ({
    status: HEALTH_STATUS_OK,
  }));
}
