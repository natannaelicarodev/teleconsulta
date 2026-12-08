import { z } from 'zod';

export const HEALTH_STATUS_OK = 'ok' as const;

/** Response body of the signaling server's GET /health. */
export const HealthResponseSchema = z.object({
  status: z.literal(HEALTH_STATUS_OK),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
