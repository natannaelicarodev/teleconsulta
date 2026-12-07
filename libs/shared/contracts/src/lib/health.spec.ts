import { HEALTH_STATUS_OK, type HealthResponse } from './health.js';

describe('HealthResponse', () => {
  it('uses "ok" as the healthy status', () => {
    const body: HealthResponse = { status: HEALTH_STATUS_OK };
    expect(body).toEqual({ status: 'ok' });
  });
});
