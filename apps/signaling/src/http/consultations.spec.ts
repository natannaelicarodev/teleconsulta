import {
  ConsultationStatusResponseSchema,
  CreateConsultationResponseSchema,
} from '@teleconsulta/contracts';
import { Writable } from 'node:stream';
import type { IceServer } from '@teleconsulta/contracts';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app';
import { parseAllowedOrigins } from '../allowed-origins';
import {
  TurnCredentialsError,
  type MeteredClient,
  type MeteredCredential,
} from '../ice/metered-turn';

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

/** Metered that never answers, or always fails; counts every request. */
class StuckMetered implements MeteredClient {
  operations = 0;
  constructor(private readonly mode: 'hang' | 'fail') {}
  private answer<T>(): Promise<T> {
    this.operations++;
    return this.mode === 'hang'
      ? new Promise<T>(() => undefined)
      : Promise.reject(new TurnCredentialsError('http-status'));
  }
  create(): Promise<MeteredCredential> {
    return this.answer();
  }
  list(): Promise<MeteredCredential[]> {
    return this.answer();
  }
  iceServers(): Promise<IceServer[]> {
    return this.answer();
  }
  remove(): Promise<void> {
    return this.answer();
  }
}

describe('POST /consultations warms up the TURN credential', () => {
  let app: FastifyInstance;

  function withMetered(metered: MeteredClient | null) {
    const logLines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        logLines.push(chunk.toString());
        callback();
      },
    });
    app = buildApp({ logger: { level: 'trace', stream }, turn: metered });
    return logLines;
  }

  const create = () => app.inject({ method: 'POST', url: '/consultations' });

  afterEach(async () => {
    await app.close();
  });

  it('answers 201 without waiting for a Metered that never answers', async () => {
    const metered = new StuckMetered('hang');
    withMetered(metered);
    expect((await create()).statusCode).toBe(201);
    expect(metered.operations).toBe(1);
  });

  it('many POSTs in a row make at most one request to Metered', async () => {
    const metered = new StuckMetered('hang');
    withMetered(metered);
    for (let i = 0; i < 5; i++) {
      expect((await create()).statusCode).toBe(201);
    }
    expect(metered.operations).toBe(1);
  });

  it('answers 201 when Metered fails, logging only the reason', async () => {
    const metered = new StuckMetered('fail');
    const logLines = withMetered(metered);
    expect((await create()).statusCode).toBe(201);
    // Let the warm-up fail behind the response.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const failure = logLines.find((line) =>
      line.includes('turn-credential-warmup-failed'),
    );
    expect(failure).toContain('"reason":"http-status"');
    // Within the 1 min backoff, further POSTs do not ask Metered again.
    const before = metered.operations;
    expect((await create()).statusCode).toBe(201);
    expect(metered.operations).toBe(before);
  });

  it('does nothing without TURN configured', async () => {
    withMetered(null);
    expect((await create()).statusCode).toBe(201);
  });
});
