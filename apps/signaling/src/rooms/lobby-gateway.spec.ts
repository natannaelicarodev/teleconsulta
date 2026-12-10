import { Writable } from 'node:stream';
import type { AddressInfo } from 'node:net';
import type {
  Ack,
  ClientToServerEvents,
  ConsultationJoin,
  CreateConsultationResponse,
  JoinAck,
  ServerToClientEvents,
} from '@teleconsulta/contracts';
import type { FastifyInstance } from 'fastify';
import { io as connect, type Socket } from 'socket.io-client';
import { parseAllowedOrigins } from '../allowed-origins';
import { buildApp } from '../app';
import { MEDIA_STATE_LIMIT, MEDIA_STATE_WINDOW_MS } from './lobby-gateway';
import {
  ConsultationStore,
  PATIENT_SEAT_RESERVATION_MS,
  type Clock,
} from './consultation-store';

/**
 * Integration tests: a real server on a random port and real Socket.IO
 * clients over WebSocket. Time is controlled by a fake clock injected in the
 * store; the server itself has no timers.
 */

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const ORIGIN = 'https://teleconsulta-8cv.pages.dev';
const SDP = 'v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\n';
const CANDIDATE =
  'candidate:842163049 1 udp 1677729535 192.0.2.10 3478 typ srflx raddr 0.0.0.0 rport 0';

class FakeClock implements Clock {
  time = 1_000_000;
  now(): number {
    return this.time;
  }
}

let app: FastifyInstance;
let url: string;
let clock: FakeClock;
let store: ConsultationStore;
let logLines: string[];
const clients: Client[] = [];

beforeEach(async () => {
  clock = new FakeClock();
  store = new ConsultationStore(clock);
  logLines = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString());
      callback();
    },
  });
  app = buildApp({
    logger: { level: 'trace', stream },
    clock,
    store,
    isAllowedOrigin: parseAllowedOrigins(ORIGIN, { production: true }),
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  url = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.disconnect();
  }
  await app.close();
});

async function connectClient(origin = ORIGIN): Promise<Client> {
  const client: Client = connect(url, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    extraHeaders: { origin },
  });
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    client.once('connect', () => resolve());
    client.once('connect_error', reject);
  });
  return client;
}

async function createConsultation(): Promise<CreateConsultationResponse> {
  const response = await app.inject({ method: 'POST', url: '/consultations' });
  return response.json();
}

function join(client: Client, payload: ConsultationJoin): Promise<JoinAck> {
  return client.emitWithAck('consultation:join', payload);
}

/** Resolves with the next payload of an event. */
function next<E extends keyof ServerToClientEvents>(
  client: Client,
  event: E,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve) => {
    client.once(event as 'peer:left', (payload: unknown) =>
      resolve(payload as Parameters<ServerToClientEvents[E]>[0]),
    );
  });
}

/** Collects every payload of an event, to prove something was not sent. */
function record<E extends keyof ServerToClientEvents>(
  client: Client,
  event: E,
): unknown[] {
  const received: unknown[] = [];
  client.on(event as 'peer:left', (payload: unknown) => received.push(payload));
  return received;
}

/** A round trip that proves the server handled everything sent before it. */
async function flush(client: Client): Promise<void> {
  await client.emitWithAck('lobby:admit', { consultationId: 'x' });
}

function tokenOf(ack: JoinAck): string {
  if (!ack.ok || ack.role !== 'patient') {
    throw new Error(`unexpected join ack ${JSON.stringify(ack)}`);
  }
  return ack.participantToken;
}

async function doctorAndPatient() {
  const consultation = await createConsultation();
  const doctor = await connectClient();
  await join(doctor, {
    consultationId: consultation.consultationId,
    role: 'doctor',
    displayName: 'Dra. Ana',
    doctorKey: consultation.doctorKey,
  });
  const patient = await connectClient();
  const waiting = next(doctor, 'lobby:patient-waiting');
  const ack = await join(patient, {
    consultationId: consultation.consultationId,
    role: 'patient',
    displayName: 'Maria Souza',
  });
  await waiting;
  return { consultation, doctor, patient, token: tokenOf(ack) };
}

async function admitted() {
  const context = await doctorAndPatient();
  const admittedEvent = next(context.patient, 'lobby:admitted');
  await context.doctor.emitWithAck('lobby:admit', {
    consultationId: context.consultation.consultationId,
  });
  await admittedEvent;
  return context;
}

describe('waiting room', () => {
  it('runs the whole flow: patient waits, doctor is told and admits', async () => {
    const consultation = await createConsultation();
    const doctor = await connectClient();
    expect(
      await join(doctor, {
        consultationId: consultation.consultationId,
        role: 'doctor',
        displayName: 'Dra. Ana',
        doctorKey: consultation.doctorKey,
      }),
    ).toEqual({ ok: true, role: 'doctor', patient: null });

    const patient = await connectClient();
    const waiting = next(doctor, 'lobby:patient-waiting');
    const ack = await join(patient, {
      consultationId: consultation.consultationId,
      role: 'patient',
      displayName: '  Maria Souza ',
    });
    expect(ack).toMatchObject({ ok: true, role: 'patient', status: 'waiting' });
    expect(await waiting).toEqual({ patientName: 'Maria Souza' });

    const admittedEvent = next(patient, 'lobby:admitted');
    expect(
      await doctor.emitWithAck('lobby:admit', {
        consultationId: consultation.consultationId,
      }),
    ).toEqual({ ok: true });
    expect(await admittedEvent).toEqual({});
  });

  it('tells a doctor who joins late that a patient is waiting', async () => {
    const consultation = await createConsultation();
    const patient = await connectClient();
    await join(patient, {
      consultationId: consultation.consultationId,
      role: 'patient',
      displayName: 'Maria',
    });
    const doctor = await connectClient();
    expect(
      await join(doctor, {
        consultationId: consultation.consultationId,
        role: 'doctor',
        displayName: 'Dra. Ana',
        doctorKey: consultation.doctorKey,
      }),
    ).toEqual({
      ok: true,
      role: 'doctor',
      patient: { name: 'Maria', status: 'waiting' },
    });
  });

  it('denies: the patient is told and disconnected, the doctor gets no peer:left', async () => {
    const { consultation, doctor, patient } = await doctorAndPatient();
    const peerLeft = record(doctor, 'peer:left');
    const denied = next(patient, 'lobby:denied');
    const disconnected = new Promise((resolve) =>
      patient.once('disconnect', resolve),
    );
    expect(
      await doctor.emitWithAck('lobby:deny', {
        consultationId: consultation.consultationId,
      }),
    ).toEqual({ ok: true });
    expect(await denied).toEqual({});
    await disconnected;
    await flush(doctor);
    expect(peerLeft).toEqual([]);
  });

  it('refuses the denied token, but accepts a patient without a token', async () => {
    const { consultation, doctor, token } = await doctorAndPatient();
    await doctor.emitWithAck('lobby:deny', {
      consultationId: consultation.consultationId,
    });
    const back = await connectClient();
    expect(
      await join(back, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'Maria',
        participantToken: token,
      }),
    ).toEqual({ ok: false, error: 'forbidden' });

    const fresh = await connectClient();
    const waiting = next(doctor, 'lobby:patient-waiting');
    expect(
      await join(fresh, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'João',
      }),
    ).toMatchObject({ ok: true, status: 'waiting' });
    expect(await waiting).toEqual({ patientName: 'João' });
  });

  it('only the doctor can admit or deny', async () => {
    const { consultation, patient } = await doctorAndPatient();
    for (const event of ['lobby:admit', 'lobby:deny'] as const) {
      expect(
        await patient.emitWithAck(event, {
          consultationId: consultation.consultationId,
        }),
      ).toEqual({ ok: false, error: 'forbidden' });
    }
  });

  it('refuses a doctor with a wrong key', async () => {
    const consultation = await createConsultation();
    const other = await createConsultation();
    const impostor = await connectClient();
    expect(
      await join(impostor, {
        consultationId: consultation.consultationId,
        role: 'doctor',
        displayName: 'Dr. Falso',
        doctorKey: other.doctorKey,
      }),
    ).toEqual({ ok: false, error: 'forbidden' });
  });

  it('answers not-found for an unknown consultation', async () => {
    const client = await connectClient();
    expect(
      await join(client, {
        consultationId: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
        role: 'patient',
        displayName: 'Maria',
      }),
    ).toEqual({ ok: false, error: 'not-found' });
  });

  it('answers room-full to a second patient', async () => {
    const { consultation } = await doctorAndPatient();
    const second = await connectClient();
    expect(
      await join(second, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'João',
      }),
    ).toEqual({ ok: false, error: 'room-full' });
  });

  it('answers invalid-payload and keeps the connection', async () => {
    const client = await connectClient();
    const raw = client as unknown as {
      emitWithAck(event: string, payload: unknown): Promise<unknown>;
    };
    expect(
      await raw.emitWithAck('consultation:join', { role: 'admin' }),
    ).toEqual({ ok: false, error: 'invalid-payload' });
    expect(
      await raw.emitWithAck('signal:description', {
        type: 'rollback',
        sdp: SDP,
      }),
    ).toEqual({ ok: false, error: 'invalid-payload' });
    expect(client.connected).toBe(true);
  });
});

describe('leaving and coming back', () => {
  it('tells the doctor when the waiting patient leaves', async () => {
    const { doctor, patient } = await doctorAndPatient();
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    expect(await left).toEqual({ reason: 'disconnected' });
  });

  it('a doctor reload replaces the old connection without peer:left', async () => {
    const { consultation, patient } = await doctorAndPatient();
    const peerLeft = record(patient, 'peer:left');
    const reloaded = await connectClient();
    expect(
      await join(reloaded, {
        consultationId: consultation.consultationId,
        role: 'doctor',
        displayName: 'Dra. Ana',
        doctorKey: consultation.doctorKey,
      }),
    ).toEqual({
      ok: true,
      role: 'doctor',
      patient: { name: 'Maria Souza', status: 'waiting' },
    });
    await flush(patient);
    expect(peerLeft).toEqual([]);
    // The reloaded doctor can admit.
    expect(
      await reloaded.emitWithAck('lobby:admit', {
        consultationId: consultation.consultationId,
      }),
    ).toEqual({ ok: true });
  });

  it('a doctor reload after admission sees the admitted patient', async () => {
    const { consultation } = await admitted();
    const reloaded = await connectClient();
    expect(
      await join(reloaded, {
        consultationId: consultation.consultationId,
        role: 'doctor',
        displayName: 'Dra. Ana',
        doctorKey: consultation.doctorKey,
      }),
    ).toEqual({
      ok: true,
      role: 'doctor',
      patient: { name: 'Maria Souza', status: 'admitted' },
    });
  });

  it('the waiting patient comes back with the token within 60 s', async () => {
    const { consultation, doctor, patient, token } = await doctorAndPatient();
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;
    clock.time += PATIENT_SEAT_RESERVATION_MS - 1;

    const back = await connectClient();
    const waiting = next(doctor, 'lobby:patient-waiting');
    expect(
      await join(back, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'Maria Souza',
        participantToken: token,
      }),
    ).toEqual({
      ok: true,
      role: 'patient',
      participantToken: token,
      status: 'waiting',
    });
    expect(await waiting).toEqual({ patientName: 'Maria Souza' });
  });

  it('the admitted patient comes back: status admitted, doctor told patient-returned', async () => {
    const { consultation, doctor, patient, token } = await admitted();
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;

    const back = await connectClient();
    const returned = next(doctor, 'lobby:patient-returned');
    expect(
      await join(back, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'Maria Souza',
        participantToken: token,
      }),
    ).toMatchObject({ ok: true, status: 'admitted' });
    expect(await returned).toEqual({ patientName: 'Maria Souza' });
    // And the relay works again.
    expect(
      await back.emitWithAck('signal:description', { type: 'offer', sdp: SDP }),
    ).toEqual({ ok: true });
  });

  it('a new patient gets room-full within 60 s and enters after 60 s', async () => {
    const { consultation, doctor, patient } = await doctorAndPatient();
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;

    clock.time += PATIENT_SEAT_RESERVATION_MS - 1;
    const early = await connectClient();
    expect(
      await join(early, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'João',
      }),
    ).toEqual({ ok: false, error: 'room-full' });

    clock.time += 1;
    const later = await connectClient();
    expect(
      await join(later, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'João',
      }),
    ).toMatchObject({ ok: true, status: 'waiting' });
  });

  it('the old token no longer takes the seat after 60 s', async () => {
    const { consultation, doctor, patient, token } = await doctorAndPatient();
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;
    clock.time += PATIENT_SEAT_RESERVATION_MS;

    const someoneElse = await connectClient();
    await join(someoneElse, {
      consultationId: consultation.consultationId,
      role: 'patient',
      displayName: 'João',
    });
    const back = await connectClient();
    expect(
      await join(back, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'Maria Souza',
        participantToken: token,
      }),
    ).toEqual({ ok: false, error: 'room-full' });
  });

  it('a live patient reconnection replaces the socket without telling the doctor', async () => {
    const { consultation, doctor, token } = await doctorAndPatient();
    const peerLeft = record(doctor, 'peer:left');
    const waitingAgain = record(doctor, 'lobby:patient-waiting');
    const back = await connectClient();
    expect(
      await join(back, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'Maria Souza',
        participantToken: token,
      }),
    ).toMatchObject({ ok: true, status: 'waiting' });
    await flush(doctor);
    expect(peerLeft).toEqual([]);
    expect(waitingAgain).toEqual([]);
  });
});

describe('signal relay', () => {
  it('is refused before admission', async () => {
    const { doctor, patient } = await doctorAndPatient();
    expect(
      await patient.emitWithAck('signal:description', {
        type: 'offer',
        sdp: SDP,
      }),
    ).toEqual({ ok: false, error: 'not-admitted' });
    expect(
      await doctor.emitWithAck('signal:candidate', { candidate: CANDIDATE }),
    ).toEqual({ ok: false, error: 'not-admitted' });
  });

  it('relays descriptions, candidates and the call:ended to the other side only', async () => {
    const { doctor, patient } = await admitted();
    const doctorEcho = record(doctor, 'signal:description');

    const description = next(patient, 'signal:description');
    await doctor.emitWithAck('signal:description', { type: 'offer', sdp: SDP });
    expect(await description).toEqual({ type: 'offer', sdp: SDP });

    const candidate = next(doctor, 'signal:candidate');
    await patient.emitWithAck('signal:candidate', {
      candidate: CANDIDATE,
      sdpMid: '0',
      sdpMLineIndex: 0,
    });
    expect(await candidate).toEqual({
      candidate: CANDIDATE,
      sdpMid: '0',
      sdpMLineIndex: 0,
    });

    const ended = next(patient, 'call:ended');
    expect(await doctor.emitWithAck('call:end', { duration: 42 })).toEqual<Ack>(
      { ok: true },
    );
    expect(await ended).toEqual({ duration: 42 });

    await flush(doctor);
    expect(doctorEcho).toEqual([]);
  });
});

describe('call:end', () => {
  const getConsultation = (id: string) =>
    app.inject({ method: 'GET', url: `/consultations/${id}` });
  const getIceServers = (id: string, credential: string) =>
    app.inject({
      method: 'GET',
      url: `/ice-servers?consultationId=${id}`,
      headers: { authorization: `Bearer ${credential}` },
    });

  it('ends the consultation and relays the reason to the other side', async () => {
    const { consultation, doctor, patient, token } = await admitted();
    const id = consultation.consultationId;
    expect((await getConsultation(id)).statusCode).toBe(200);
    const doctorLeft = record(doctor, 'peer:left');
    const patientLeft = record(patient, 'peer:left');

    const ended = next(doctor, 'call:ended');
    expect(
      await patient.emitWithAck('call:end', {
        duration: 30,
        reason: 'connection-lost',
      }),
    ).toEqual<Ack>({ ok: true });
    expect(await ended).toEqual({ duration: 30, reason: 'connection-lost' });

    // F5 on "Chamada encerrada": the page asks first, then joins.
    expect((await getConsultation(id)).statusCode).toBe(404);
    expect((await getIceServers(id, consultation.doctorKey)).statusCode).toBe(
      404,
    );
    expect((await getIceServers(id, token)).statusCode).toBe(404);
    expect(
      await doctor.emitWithAck('signal:description', {
        type: 'offer',
        sdp: SDP,
      }),
    ).toEqual({ ok: false, error: 'not-admitted' });
    const again = await connectClient();
    expect(
      await join(again, {
        consultationId: id,
        role: 'doctor',
        displayName: 'Dra. Ana',
        doctorKey: consultation.doctorKey,
      }),
    ).toEqual({ ok: false, error: 'not-found' });

    // Unbound sockets: closing them tells nobody and leaves nothing behind.
    patient.disconnect();
    await flush(doctor);
    doctor.disconnect();
    await flush(again);
    expect(doctorLeft).toEqual([]);
    expect(patientLeft).toEqual([]);
    expect(store.size).toBe(0);

    const log = logLines.join('\n');
    expect(log).toContain('consultation ended');
    expect(log).toContain('connection-lost');
  });

  it('relays a call:end without reason as it came', async () => {
    const { doctor, patient } = await admitted();
    const ended = next(patient, 'call:ended');

    await doctor.emitWithAck('call:end', { duration: 5 });

    expect(await ended).toEqual({ duration: 5 });
    expect(logLines.join('\n')).toContain('hang-up');
  });

  it('refuses an unknown reason and keeps the consultation', async () => {
    const { consultation, doctor, patient } = await admitted();
    const ended = record(patient, 'call:ended');

    expect(
      await doctor.emitWithAck('call:end', {
        duration: 5,
        reason: 'timeout',
      } as never),
    ).toEqual({ ok: false, error: 'invalid-payload' });

    await flush(doctor);
    expect(ended).toEqual([]);
    expect(
      (await getConsultation(consultation.consultationId)).statusCode,
    ).toBe(200);
    expect(
      await doctor.emitWithAck('signal:description', {
        type: 'offer',
        sdp: SDP,
      }),
    ).toEqual({ ok: true });
  });

  it('ends without the other side, and the reserved seat cannot bring it back', async () => {
    const { consultation, doctor, patient, token } = await admitted();
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;
    const ended = record(doctor, 'call:ended');

    expect(await doctor.emitWithAck('call:end', { duration: 12 })).toEqual<Ack>(
      { ok: true },
    );

    clock.time += PATIENT_SEAT_RESERVATION_MS / 2;
    const back = await connectClient();
    expect(
      await join(back, {
        consultationId: consultation.consultationId,
        role: 'patient',
        displayName: 'Maria Souza',
        participantToken: token,
      }),
    ).toEqual({ ok: false, error: 'not-found' });
    expect(ended).toEqual([]);
    expect(store.size).toBe(0);
  });

  it('ends once when both sides end at the same time', async () => {
    const { doctor, patient } = await admitted();
    const doctorEnded = record(doctor, 'call:ended');
    const patientEnded = record(patient, 'call:ended');

    const acks = await Promise.all([
      doctor.emitWithAck('call:end', { duration: 8 }),
      patient.emitWithAck('call:end', { duration: 8 }),
    ]);
    await flush(doctor);
    await flush(patient);

    // Either may reach the server first: one wins, the other is refused.
    expect(acks).toHaveLength(2);
    expect(acks).toContainEqual({ ok: true });
    expect(acks).toContainEqual({ ok: false, error: 'not-admitted' });
    expect(doctorEnded.length + patientEnded.length).toBe(1);
    expect(store.size).toBe(0);
  });

  it('ends nothing before the admission', async () => {
    const { consultation, doctor, patient } = await doctorAndPatient();

    expect(await doctor.emitWithAck('call:end', { duration: 0 })).toEqual({
      ok: false,
      error: 'not-admitted',
    });
    expect(await patient.emitWithAck('call:end', { duration: 0 })).toEqual({
      ok: false,
      error: 'not-admitted',
    });

    const admittedEvent = next(patient, 'lobby:admitted');
    expect(
      await doctor.emitWithAck('lobby:admit', {
        consultationId: consultation.consultationId,
      }),
    ).toEqual({ ok: true });
    await admittedEvent;
  });
});

describe('media:state', () => {
  const ON = { audio: true, video: true };
  const MUTED = { audio: false, video: true };
  const CAMERA_OFF = { audio: true, video: false };

  /** Joins and records the order of the join ack and of media:state. */
  async function joinRecordingOrder(client: Client, payload: ConsultationJoin) {
    const order: string[] = [];
    const states: unknown[] = [];
    client.on('media:state', (state) => {
      order.push('media:state');
      states.push(state);
    });
    const ack = await new Promise<JoinAck>((resolve) => {
      client.emit('consultation:join', payload, (response) => {
        order.push('ack');
        resolve(response);
      });
    });
    await flush(client);
    return { order, ack, states };
  }

  function doctorJoin(id: string, doctorKey: string): ConsultationJoin {
    return {
      consultationId: id,
      role: 'doctor',
      displayName: 'Dra. Ana',
      doctorKey,
    };
  }

  function patientJoin(id: string, token?: string): ConsultationJoin {
    return {
      consultationId: id,
      role: 'patient',
      displayName: 'Maria Souza',
      ...(token === undefined ? {} : { participantToken: token }),
    };
  }

  it('relays each side to the other, never back to the sender', async () => {
    const { doctor, patient } = await admitted();
    const doctorGot = record(doctor, 'media:state');

    const toPatient = next(patient, 'media:state');
    expect(await doctor.emitWithAck('media:state', MUTED)).toEqual<Ack>({
      ok: true,
    });
    expect(await toPatient).toEqual(MUTED);

    const toDoctor = next(doctor, 'media:state');
    await patient.emitWithAck('media:state', CAMERA_OFF);
    expect(await toDoctor).toEqual(CAMERA_OFF);

    await flush(doctor);
    expect(doctorGot).toEqual([CAMERA_OFF]);
  });

  it('refuses extra fields and wrong types, and relays nothing', async () => {
    const { doctor, patient } = await admitted();
    const patientGot = record(patient, 'media:state');

    for (const payload of [
      { ...ON, name: 'Maria Souza' },
      { audio: 'yes', video: true },
      { audio: true },
    ]) {
      expect(await doctor.emitWithAck('media:state', payload as never)).toEqual(
        { ok: false, error: 'invalid-payload' },
      );
    }

    await flush(doctor);
    await flush(patient);
    expect(patientGot).toEqual([]);
  });

  it('is refused before the admission', async () => {
    const { doctor, patient } = await doctorAndPatient();
    for (const client of [doctor, patient]) {
      expect(await client.emitWithAck('media:state', ON)).toEqual({
        ok: false,
        error: 'not-admitted',
      });
    }
  });

  it('does not relay the same state twice in a row', async () => {
    const { doctor, patient } = await admitted();
    const patientGot = record(patient, 'media:state');

    for (const state of [ON, ON, MUTED, MUTED, ON]) {
      expect(await doctor.emitWithAck('media:state', state)).toEqual({
        ok: true,
      });
    }

    await flush(patient);
    expect(patientGot).toEqual([ON, MUTED, ON]);
  });

  it('limits each connection to a few messages per second', async () => {
    const { doctor, patient } = await admitted();
    const patientGot = record(patient, 'media:state');
    const states = [ON, MUTED, ON, MUTED, ON, MUTED];

    const acks: Ack[] = [];
    for (const state of states) {
      acks.push(await doctor.emitWithAck('media:state', state));
    }
    expect(acks.slice(0, MEDIA_STATE_LIMIT)).toEqual(
      Array(MEDIA_STATE_LIMIT).fill({ ok: true }),
    );
    expect(acks[MEDIA_STATE_LIMIT]).toEqual({
      ok: false,
      error: 'rate-limited',
    });
    // Invalid messages count too.
    expect(
      await doctor.emitWithAck('media:state', { audio: 1 } as never),
    ).toEqual({ ok: false, error: 'rate-limited' });
    // The other connection has its own budget.
    expect(await patient.emitWithAck('media:state', CAMERA_OFF)).toEqual({
      ok: true,
    });

    clock.time += MEDIA_STATE_WINDOW_MS;
    expect(await doctor.emitWithAck('media:state', CAMERA_OFF)).toEqual({
      ok: true,
    });

    await flush(patient);
    expect(patientGot).toEqual([
      ...states.slice(0, MEDIA_STATE_LIMIT),
      CAMERA_OFF,
    ]);
  });

  it('counts invalid messages against the limit', async () => {
    const { doctor, patient } = await admitted();
    const patientGot = record(patient, 'media:state');

    for (let i = 0; i < MEDIA_STATE_LIMIT; i += 1) {
      expect(
        await doctor.emitWithAck('media:state', { audio: 1 } as never),
      ).toEqual({ ok: false, error: 'invalid-payload' });
    }
    expect(await doctor.emitWithAck('media:state', MUTED)).toEqual({
      ok: false,
      error: 'rate-limited',
    });

    await flush(doctor);
    await flush(patient);
    expect(patientGot).toEqual([]);
  });

  it('keeps the state while the patient is away and hands it over after the join ack', async () => {
    const { consultation, doctor, patient, token } = await admitted();
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;

    expect(await doctor.emitWithAck('media:state', CAMERA_OFF)).toEqual({
      ok: true,
    });

    const back = await connectClient();
    const { order, ack, states } = await joinRecordingOrder(
      back,
      patientJoin(consultation.consultationId, token),
    );
    expect(ack).toMatchObject({ ok: true, status: 'admitted' });
    expect(order).toEqual(['ack', 'media:state']);
    expect(states).toEqual([CAMERA_OFF]);
  });

  it('keeps the state while the doctor is away and hands it over after the join ack', async () => {
    const { consultation, doctor, patient } = await admitted();
    await patient.emitWithAck('media:state', MUTED);
    const left = next(patient, 'peer:left');
    doctor.disconnect();
    await left;
    await patient.emitWithAck('media:state', CAMERA_OFF);

    const back = await connectClient();
    const { order, states } = await joinRecordingOrder(
      back,
      doctorJoin(consultation.consultationId, consultation.doctorKey),
    );

    // Only the latest one.
    expect(order).toEqual(['ack', 'media:state']);
    expect(states).toEqual([CAMERA_OFF]);
  });

  it('hands the patient state to a doctor who returns while the patient is in the reservation', async () => {
    const { consultation, doctor, patient } = await admitted();
    await patient.emitWithAck('media:state', MUTED);
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;
    doctor.disconnect();

    const back = await connectClient();
    const { order, ack, states } = await joinRecordingOrder(
      back,
      doctorJoin(consultation.consultationId, consultation.doctorKey),
    );

    // The ack does not report an away patient, but the state still comes.
    expect(ack).toEqual({ ok: true, role: 'doctor', patient: null });
    expect(order).toEqual(['ack', 'media:state']);
    expect(states).toEqual([MUTED]);
  });

  it('hands nothing over without an admitted patient or a recorded state', async () => {
    const { consultation, doctor } = await doctorAndPatient();
    doctor.disconnect();
    const waitingRoom = await connectClient();
    const first = await joinRecordingOrder(
      waitingRoom,
      doctorJoin(consultation.consultationId, consultation.doctorKey),
    );
    expect(first.order).toEqual(['ack']);

    const other = await admitted();
    other.doctor.disconnect();
    const noState = await connectClient();
    const second = await joinRecordingOrder(
      noState,
      doctorJoin(
        other.consultation.consultationId,
        other.consultation.doctorKey,
      ),
    );
    expect(second.order).toEqual(['ack']);
  });

  it('does not hand the previous call state to a new patient', async () => {
    const { consultation, doctor, patient } = await admitted();
    await doctor.emitWithAck('media:state', CAMERA_OFF);
    await patient.emitWithAck('media:state', MUTED);
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;

    // The reservation expires: the doctor's next state is refused.
    clock.time += PATIENT_SEAT_RESERVATION_MS;
    expect(await doctor.emitWithAck('media:state', ON)).toEqual({
      ok: false,
      error: 'not-admitted',
    });

    const fresh = await connectClient();
    const waiting = next(doctor, 'lobby:patient-waiting');
    const ack = await join(fresh, patientJoin(consultation.consultationId));
    await waiting;
    const admittedEvent = next(fresh, 'lobby:admitted');
    await doctor.emitWithAck('lobby:admit', {
      consultationId: consultation.consultationId,
    });
    await admittedEvent;
    fresh.disconnect();
    await flush(doctor);

    const back = await connectClient();
    const { order } = await joinRecordingOrder(
      back,
      patientJoin(consultation.consultationId, tokenOf(ack)),
    );
    expect(order).toEqual(['ack']);
  });
});

describe('origin check', () => {
  it('refuses a WebSocket from an origin outside the list', async () => {
    // Control: the same server accepts the listed origin, so the refusal
    // below is the origin check and not a server that is down.
    const allowed = await connectClient(ORIGIN);
    expect(allowed.connected).toBe(true);

    const error = await connectClient(
      'https://teleconsulta-8cv.pages.dev.evil.com',
    ).then(
      () => null,
      (reason: unknown) => reason,
    );
    // connect_error from the transport: allowRequest refused the handshake,
    // so the upgrade got an HTTP error instead of 101 Switching Protocols.
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('websocket error');
    expect(
      (error as { description?: { message?: string } }).description?.message,
    ).toBe('Unexpected server response: 400');
  });
});

describe('logs', () => {
  it('never contain names, keys, tokens, SDP or candidates', async () => {
    const { consultation, doctor, patient, token } = await admitted();
    await doctor.emitWithAck('signal:description', { type: 'offer', sdp: SDP });
    await patient.emitWithAck('signal:candidate', { candidate: CANDIDATE });
    await doctor.emitWithAck('media:state', { audio: false, video: true });
    const left = next(doctor, 'peer:left');
    patient.disconnect();
    await left;

    const log = logLines.join('\n');
    expect(log).toContain(consultation.consultationId);
    for (const secret of [
      'Maria Souza',
      'Dra. Ana',
      consultation.doctorKey,
      token,
      'v=0',
      'typ srflx',
    ]) {
      expect(log).not.toContain(secret);
    }
  });
});
