import { HEALTH_STATUS_OK, HealthResponseSchema } from './health.js';

describe('HealthResponseSchema', () => {
  it('accepts the healthy body', () => {
    expect(HealthResponseSchema.parse({ status: HEALTH_STATUS_OK })).toEqual({
      status: 'ok',
    });
  });

  it.each([{}, { status: 'down' }, null, 'ok'])('rejects %j', (body) => {
    expect(HealthResponseSchema.safeParse(body).success).toBe(false);
  });
});
