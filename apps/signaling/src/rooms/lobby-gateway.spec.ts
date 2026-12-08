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
import { PATIENT_SEAT_RESERVATION_MS, type Clock } from './consultation-store';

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
let logLines: string[];
const clients: Client[] = [];

beforeEach(async () => {
  clock = new FakeClock();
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

  it('relays descriptions, candidates and call:end to the other side only', async () => {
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
