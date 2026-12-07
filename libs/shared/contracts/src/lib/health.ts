export const HEALTH_STATUS_OK = 'ok' as const;

/** Response body of the signaling server's GET /health. */
export interface HealthResponse {
  status: typeof HEALTH_STATUS_OK;
}
