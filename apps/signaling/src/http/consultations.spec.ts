import {
  ConsultationStatusResponseSchema,
  CreateConsultationResponseSchema,
} from '@teleconsulta/contracts';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app';
import { parseAllowedOrigins } from '../allowed-origins';

describe('consultations REST', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = buildApp({
      isAllowedOrigin: parseAllowedOrigins(
        'https://teleconsulta-8cv.pages.dev',
        {
          production: true,
        },
      ),
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it('creates a consultation and finds it', async () => {
    const created = await app.inject({ method: 'POST', url: '/consultations' });
    expect(created.statusCode).toBe(201);
    const body = CreateConsultationResponseSchema.parse(created.json());

    const found = await app.inject({
      method: 'GET',
      url: `/consultations/${body.consultationId}`,
    });
    expect(found.statusCode).toBe(200);
    expect(ConsultationStatusResponseSchema.parse(found.json())).toEqual({
      consultationId: body.consultationId,
      status: 'open',
    });
    // The doctor key is only ever returned to whoever created it.
    expect(found.body).not.toContain(body.doctorKey);
  });

  it.each([
    ['an unknown id', '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e'],
    ['an id that is not a UUID', 'abc'],
  ])('answers 404 for %s', async (_label, id) => {
    const response = await app.inject({
      method: 'GET',
      url: `/consultations/${id}`,
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'not-found' });
  });

  describe('CORS', () => {
    it('allows a listed origin', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/consultations',
        headers: { origin: 'https://teleconsulta-8cv.pages.dev' },
      });
      expect(response.headers['access-control-allow-origin']).toBe(
        'https://teleconsulta-8cv.pages.dev',
      );
    });

    it('answers a preflight from a listed origin', async () => {
      const response = await app.inject({
        method: 'OPTIONS',
        url: '/consultations',
        headers: {
          origin: 'https://teleconsulta-8cv.pages.dev',
          'access-control-request-method': 'POST',
        },
      });
      expect(response.statusCode).toBe(204);
      expect(response.headers['access-control-allow-origin']).toBe(
        'https://teleconsulta-8cv.pages.dev',
      );
    });

    it('gives no CORS permission to an origin outside the list', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/consultations',
        headers: { origin: 'https://teleconsulta-8cv.pages.dev.evil.com' },
      });
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});
