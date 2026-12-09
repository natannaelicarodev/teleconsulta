import { Writable } from 'node:stream';
import {
  IceServersResponseSchema,
  type IceServer,
} from '@teleconsulta/contracts';
import type { FastifyInstance } from 'fastify';
import { parseAllowedOrigins } from '../allowed-origins';
import { buildApp } from '../app';
import { ConsultationStore, type Clock } from '../rooms/consultation-store';
import { CredentialLimits } from './credential-limits';
import {
  PUBLIC_STUN_SERVERS,
  TurnCredentialsError,
  type MeteredClient,
  type MeteredCredential,
} from './metered-turn';

const ORIGIN = 'https://teleconsulta-8cv.pages.dev';
const OTHER_TOKEN = 'x'.repeat(43);

class FakeClock implements Clock {
  time = 1_000_000;
  now(): number {
    return this.time;
  }
  advance(ms: number): void {
    this.time += ms;
  }
}

const TURN_ENTRY: IceServer = {
  urls: ['turn:relay.metered.ca:80?transport=tcp'],
  username: 'turn-username-value',
  credential: 'turn-credential-value',
};

/** What GET /ice-servers answers when TURN works: our STUN, then Metered. */
const TURN_SERVERS: IceServer[] = [...PUBLIC_STUN_SERVERS, TURN_ENTRY];

class FakeMetered implements MeteredClient {
  /** Every request to Metered, of any kind. */
  operations = 0;
  failWith: TurnCredentialsError | Error | null = null;
  async create(expiresAtMs: number): Promise<MeteredCredential> {
    this.operations++;
    if (this.failWith) {
      throw this.failWith;
    }
    return {
      username: 'turn-username-value',
      password: 'turn-credential-value',
      apiKey: 'turn-api-key-value',
      expiresAtMs,
    };
  }
  async list(): Promise<MeteredCredential[]> {
    this.operations++;
    return [];
  }
  async iceServers(): Promise<IceServer[]> {
    this.operations++;
    return [TURN_ENTRY];
  }
  async remove(): Promise<void> {
    this.operations++;
  }
}

interface Setup {
  app: FastifyInstance;
  store: ConsultationStore;
  clock: FakeClock;
  turn: FakeMetered;
  logLines: string[];
}

function setup({ withTurn = true } = {}): Setup {
  const clock = new FakeClock();
  const store = new ConsultationStore(clock);
  const turn = new FakeMetered();
  const logLines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString());
      callback();
    },
  });
  const app = buildApp({
    logger: { level: 'trace', stream },
    clock,
    store,
    turn: withTurn ? turn : null,
    credentialLimits: new CredentialLimits(clock),
    isAllowedOrigin: parseAllowedOrigins(ORIGIN, { production: true }),
  });
  return { app, store, clock, turn, logLines };
}

/** A consultation with the doctor and the patient joined. */
function consultation(store: ConsultationStore, { admitted = true } = {}) {
  const created = store.create();
  if (!created.ok) throw new Error('create failed');
  const { consultationId, doctorKey } = created;
  const doctorConnection = `doctor-${consultationId}`;
  store.joinDoctor(consultationId, doctorKey, doctorConnection);
  const patient = store.joinPatient(
    consultationId,
    'Maria Exemplo',
    undefined,
    `patient-${consultationId}`,
  );
  if (!patient.ok) throw new Error('join failed');
  if (admitted) {
    store.admit(consultationId, doctorConnection);
  }
  return {
    consultationId,
    doctorKey,
    patientToken: patient.participantToken,
  };
}

function ask(
  app: FastifyInstance,
  consultationId: string,
  credential: string | null,
) {
  return app.inject({
    method: 'GET',
    url: `/ice-servers?consultationId=${consultationId}`,
    headers:
      credential === null ? {} : { authorization: `Bearer ${credential}` },
  });
}

describe('GET /ice-servers', () => {
  let current: Setup;

  afterEach(async () => {
    await current.app.close();
  });

  it('gives the shared TURN credential to the doctor and to the admitted patient', async () => {
    current = setup();
    const { app, store, turn } = current;
    const room = consultation(store);

    for (const credential of [room.doctorKey, room.patientToken]) {
      const response = await ask(app, room.consultationId, credential);
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(IceServersResponseSchema.parse(response.json())).toEqual({
        iceServers: TURN_SERVERS,
      });
    }
    // One list, one creation, one read of its ICE servers: shared.
    expect(turn.operations).toBe(3);
  });

  it('logs turn-credential-warming while the credential is under 2 min old', async () => {
    current = setup();
    const { app, store, clock, logLines } = current;
    const room = consultation(store);
    await ask(app, room.consultationId, room.doctorKey);
    expect(
      logLines.filter((line) => line.includes('turn-credential-warming')),
    ).toHaveLength(1);

    clock.advance(2 * 60_000);
    await ask(app, room.consultationId, room.doctorKey);
    expect(
      logLines.filter((line) => line.includes('turn-credential-warming')),
    ).toHaveLength(1);
  });

  it('401 without a credential, or with one that is not a bearer token', async () => {
    current = setup();
    const { app, store, turn } = current;
    const room = consultation(store);
    expect((await ask(app, room.consultationId, null)).statusCode).toBe(401);
    const basic = await app.inject({
      method: 'GET',
      url: `/ice-servers?consultationId=${room.consultationId}`,
      headers: { authorization: `Basic ${room.doctorKey}` },
    });
    expect(basic.statusCode).toBe(401);
    expect((await ask(app, room.consultationId, 'short')).statusCode).toBe(401);
    expect(turn.operations).toBe(0);
  });

  it('403 with a wrong credential or the credential of another consultation', async () => {
    current = setup();
    const { app, store, turn } = current;
    const room = consultation(store);
    const other = consultation(store);
    expect((await ask(app, room.consultationId, OTHER_TOKEN)).statusCode).toBe(
      403,
    );
    expect(
      (await ask(app, room.consultationId, other.doctorKey)).statusCode,
    ).toBe(403);
    expect(
      (await ask(app, room.consultationId, other.patientToken)).statusCode,
    ).toBe(403);
    expect(turn.operations).toBe(0);
  });

  it('403 for the doctor and the patient until the patient is admitted', async () => {
    current = setup();
    const { app, store, turn } = current;
    const waiting = consultation(store, { admitted: false });
    expect(
      (await ask(app, waiting.consultationId, waiting.doctorKey)).statusCode,
    ).toBe(403);
    expect(
      (await ask(app, waiting.consultationId, waiting.patientToken)).statusCode,
    ).toBe(403);

    // A consultation just created through POST, with nobody else: the
    // doctorKey alone never gets TURN credentials.
    const created = store.create();
    if (!created.ok) throw new Error('create failed');
    expect(
      (await ask(app, created.consultationId, created.doctorKey)).statusCode,
    ).toBe(403);
    expect(turn.operations).toBe(0);
  });

  it('404 for an unknown or malformed consultation id', async () => {
    current = setup();
    const { app, turn } = current;
    expect(
      (await ask(app, '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d', OTHER_TOKEN))
        .statusCode,
    ).toBe(404);
    expect((await ask(app, 'not-an-id', OTHER_TOKEN)).statusCode).toBe(404);
    expect(turn.operations).toBe(0);
  });

  it('429 on the 11th credential in a minute for one consultation, then allowed again', async () => {
    current = setup();
    const { app, store, clock, turn } = current;
    const room = consultation(store);
    for (let i = 0; i < 10; i++) {
      expect(
        (await ask(app, room.consultationId, room.doctorKey)).statusCode,
      ).toBe(200);
    }
    const refused = await ask(app, room.consultationId, room.doctorKey);
    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe('60');
    expect(turn.operations).toBe(3);

    clock.advance(60_000);
    expect(
      (await ask(app, room.consultationId, room.doctorKey)).statusCode,
    ).toBe(200);
  });

  it('429 on the 31st credential in an hour across consultations', async () => {
    current = setup();
    const { app, store, clock } = current;
    const rooms = Array.from({ length: 4 }, () => consultation(store));
    let issued = 0;
    for (const room of rooms) {
      for (let i = 0; i < 10 && issued < 30; i++, issued++) {
        expect(
          (await ask(app, room.consultationId, room.doctorKey)).statusCode,
        ).toBe(200);
      }
    }
    const last = rooms[3];
    if (!last) throw new Error('missing room');
    const refused = await ask(app, last.consultationId, last.doctorKey);
    expect(refused.statusCode).toBe(429);

    clock.advance(60 * 60_000);
    expect(
      (await ask(app, last.consultationId, last.doctorKey)).statusCode,
    ).toBe(200);
  });

  it('without TURN configured: an empty list, with the same access rules', async () => {
    current = setup({ withTurn: false });
    const { app, store } = current;
    const room = consultation(store);
    const response = await ask(app, room.consultationId, room.patientToken);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ iceServers: [] });

    const waiting = consultation(store, { admitted: false });
    expect(
      (await ask(app, waiting.consultationId, waiting.doctorKey)).statusCode,
    ).toBe(403);
  });

  it('when Metered fails: public STUN only, and the reason is logged', async () => {
    current = setup();
    const { app, store, turn, logLines } = current;
    const room = consultation(store);
    turn.failWith = new TurnCredentialsError('timeout');

    const response = await ask(app, room.consultationId, room.doctorKey);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ iceServers: PUBLIC_STUN_SERVERS });
    const failure = logLines.find((line) =>
      line.includes('turn-credentials-failed'),
    );
    expect(failure).toContain('"reason":"timeout"');
    expect(failure).toContain(room.consultationId);
  });

  it('never logs the credential, the TURN username, password or apiKey', async () => {
    current = setup();
    const { app, store, clock, turn, logLines } = current;
    const room = consultation(store);
    await ask(app, room.consultationId, room.doctorKey);
    await ask(app, room.consultationId, room.patientToken);
    // A failing rotation whose error quotes secrets.
    turn.failWith = new Error(
      'failed ?secretKey=metered-secret turn-credential-value turn-api-key-value',
    );
    clock.advance(2 * 60 * 60_000 + 60_000);
    await ask(app, room.consultationId, room.doctorKey);

    const log = logLines.join('\n');
    expect(log).toContain('turn credentials issued');
    for (const secret of [
      room.doctorKey,
      room.patientToken,
      'turn-username-value',
      'turn-credential-value',
      'turn-api-key-value',
      'metered-secret',
    ]) {
      expect(log).not.toContain(secret);
    }
  });

  it('answers a CORS preflight that asks for the Authorization header', async () => {
    current = setup();
    const response = await current.app.inject({
      method: 'OPTIONS',
      url: '/ice-servers',
      headers: {
        origin: ORIGIN,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization',
      },
    });
    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(
      String(response.headers['access-control-allow-headers']).toLowerCase(),
    ).toContain('authorization');
  });
});
