import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { Writable } from 'node:stream';
import { buildApp } from './app';
import { serializeRequest } from './logging';

const CLIENT_ADDRESS = '203.0.113.7';
const BEARER = 'Bearer secret-token-xyz';

type LoggerObject = Exclude<
  NonNullable<FastifyServerOptions['logger']>,
  boolean
>;

interface LogLine {
  msg?: string;
  req?: unknown;
}

describe('request logs', () => {
  let app: FastifyInstance;
  let output: string[];

  function build(logger: Pick<LoggerObject, 'serializers'> = {}) {
    output = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        output.push(chunk.toString());
        callback();
      },
    });
    app = buildApp({ logger: { level: 'info', stream, ...logger } });
  }

  const lines = (): LogLine[] =>
    output
      .join('')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as LogLine);

  const request = (url: string) =>
    app.inject({
      method: 'GET',
      url,
      remoteAddress: CLIENT_ADDRESS,
      headers: { authorization: BEARER },
    });

  function expectNoClientData(): void {
    const all = output.join('');
    expect(all).not.toContain(CLIENT_ADDRESS);
    expect(all).not.toContain('remoteAddress');
    expect(all).not.toContain('remotePort');
    expect(all).not.toContain('secret-token-xyz');
  }

  afterEach(async () => {
    await app.close();
  });

  it('records only method, url and hostname for an incoming request', async () => {
    build();

    await request('/health');

    const incoming = lines().find((line) => line.msg === 'incoming request');
    expect(incoming?.req).toEqual({
      method: 'GET',
      url: '/health',
      hostname: 'localhost',
    });
    expectNoClientData();
  });

  it('keeps the address out of the 5xx error line too', async () => {
    build();
    app.get('/boom', () => {
      throw new Error('boom');
    });

    const response = await request('/boom');

    expect(response.statusCode).toBe(500);
    expect(lines().some((line) => line.msg === 'boom')).toBe(true);
    expectNoClientData();
  });

  it('wins over a req serializer passed by the caller', async () => {
    build({
      serializers: {
        req: (req: { ip: string }) => ({ remoteAddress: req.ip }),
      },
    });

    await request('/health');

    expectNoClientData();
  });

  it('serializes the request fields it is given', () => {
    const fields = serializeRequest({
      method: 'POST',
      url: '/consultations',
      hostname: 'example.test',
      ip: CLIENT_ADDRESS,
    } as Parameters<typeof serializeRequest>[0]);

    expect(fields).toEqual({
      method: 'POST',
      url: '/consultations',
      hostname: 'example.test',
    });
  });
});
