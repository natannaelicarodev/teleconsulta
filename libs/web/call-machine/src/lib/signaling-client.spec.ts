import type {
  ClientEventName,
  ConsultationJoin,
} from '@teleconsulta/contracts';
import {
  ACK_TIMEOUT_MS,
  createSignalingClient,
  type SignalingClient,
  type SignalingClientEvent,
  type SignalingSocket,
  type SignalingSocketEvent,
} from './signaling-client.js';

const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const DOCTOR_KEY = 'd'.repeat(43);
const TOKEN = 't'.repeat(43);
const OTHER_TOKEN = 'u'.repeat(43);

const PATIENT_JOIN: ConsultationJoin = {
  consultationId: CONSULTATION_ID,
  role: 'patient',
  displayName: 'Maria Exemplo',
};

const DOCTOR_JOIN: ConsultationJoin = {
  consultationId: CONSULTATION_ID,
  role: 'doctor',
  displayName: 'Dra. Exemplo',
  doctorKey: DOCTOR_KEY,
};

interface SentRequest {
  event: ClientEventName;
  payload: unknown;
  timeoutMs: number;
  respond(response: unknown): void;
  fail(): void;
}

/** Stands in for a socket.io-client socket; the test plays the server. */
class FakeSocket implements SignalingSocket {
  connected = false;
  active = false;
  connectCalls = 0;
  disconnectCalls = 0;
  readonly sent: SentRequest[] = [];
  private readonly handlers = new Map<
    SignalingSocketEvent,
    Array<(arg: unknown) => void>
  >();

  on(event: SignalingSocketEvent, listener: (arg: unknown) => void): void {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), listener]);
  }

  emitWithAck(
    event: ClientEventName,
    payload: unknown,
    timeoutMs: number,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.sent.push({
        event,
        payload,
        timeoutMs,
        respond: resolve,
        fail: () => reject(new Error('operation has timed out')),
      });
    });
  }

  connect(): void {
    this.connectCalls += 1;
    this.active = true;
  }

  /** Like socket.io-client: a local disconnect fires 'disconnect' if connected. */
  disconnect(): void {
    this.disconnectCalls += 1;
    const wasConnected = this.connected;
    this.active = false;
    this.connected = false;
    if (wasConnected) {
      this.fire('disconnect', 'io client disconnect');
    }
  }

  removeAllListeners(): void {
    this.handlers.clear();
  }

  listenerCount(): number {
    return [...this.handlers.values()].reduce(
      (total, list) => total + list.length,
      0,
    );
  }

  // --- the test plays the server and the network ---------------------------

  serverConnects(): void {
    this.connected = true;
    this.active = true;
    this.fire('connect', undefined);
  }

  /** Connection lost; Socket.IO keeps retrying unless the server closed it. */
  drops(reason = 'transport close'): void {
    this.connected = false;
    this.active = reason !== 'io server disconnect';
    this.fire('disconnect', reason);
  }

  fire(event: SignalingSocketEvent, arg: unknown): void {
    for (const handler of this.handlers.get(event) ?? []) {
      handler(arg);
    }
  }

  lastSent(): SentRequest {
    const last = this.sent.at(-1);
    if (!last) {
      throw new Error('nothing was sent');
    }
    return last;
  }
}

/** Lets pending promise callbacks run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup(): {
  socket: FakeSocket;
  client: SignalingClient;
  events: SignalingClientEvent[];
  urls: string[];
} {
  const socket = new FakeSocket();
  const urls: string[] = [];
  const client = createSignalingClient('http://localhost:3000', (url) => {
    urls.push(url);
    return socket;
  });
  const events: SignalingClientEvent[] = [];
  client.on((event) => events.push(event));
  return { socket, client, events, urls };
}

const ofType = <T extends SignalingClientEvent['type']>(
  events: SignalingClientEvent[],
  type: T,
) =>
  events.filter(
    (event): event is Extract<SignalingClientEvent, { type: T }> =>
      event.type === type,
  );

describe('createSignalingClient', () => {
  it('connects only when asked to join, then sends the join on connect', async () => {
    const { socket, client, events, urls } = setup();
    expect(urls).toEqual(['http://localhost:3000']);
    expect(client.getConnection()).toBe('idle');
    expect(socket.connectCalls).toBe(0);

    client.join(PATIENT_JOIN);
    expect(socket.connectCalls).toBe(1);
    expect(client.getConnection()).toBe('connecting');
    expect(socket.sent).toHaveLength(0);

    socket.serverConnects();
    expect(client.getConnection()).toBe('connected');
    expect(socket.lastSent()).toMatchObject({
      event: 'consultation:join',
      payload: PATIENT_JOIN,
      timeoutMs: ACK_TIMEOUT_MS,
    });

    socket.lastSent().respond({
      ok: true,
      role: 'patient',
      participantToken: TOKEN,
      status: 'waiting',
    });
    await settle();
    expect(ofType(events, 'joined')).toEqual([
      {
        type: 'joined',
        ack: {
          ok: true,
          role: 'patient',
          participantToken: TOKEN,
          status: 'waiting',
        },
      },
    ]);
    expect(ofType(events, 'connection').map((e) => e.connection)).toEqual([
      'connecting',
      'connected',
    ]);
  });

  it('sends the join right away when already connected', () => {
    const { socket, client } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    client.join({ ...PATIENT_JOIN, displayName: 'Outro Nome' });
    expect(socket.sent).toHaveLength(2);
    expect(socket.connectCalls).toBe(1);
  });

  it('on reconnection, sends the patient join again with the token the server gave', async () => {
    const { socket, client, events } = setup();
    client.join({ ...PATIENT_JOIN, participantToken: OTHER_TOKEN });
    socket.serverConnects();
    socket.lastSent().respond({
      ok: true,
      role: 'patient',
      participantToken: TOKEN,
      status: 'waiting',
    });
    await settle();

    socket.drops();
    expect(client.getConnection()).toBe('reconnecting');
    socket.serverConnects();

    expect(socket.sent).toHaveLength(2);
    expect(socket.lastSent().payload).toEqual({
      ...PATIENT_JOIN,
      participantToken: TOKEN,
    });
    expect(ofType(events, 'connection').map((e) => e.connection)).toEqual([
      'connecting',
      'connected',
      'reconnecting',
      'connected',
    ]);
  });

  it('on reconnection, sends the doctor join again with the doctor key', async () => {
    const { socket, client } = setup();
    client.join(DOCTOR_JOIN);
    socket.serverConnects();
    socket.lastSent().respond({ ok: true, role: 'doctor', patient: null });
    await settle();

    socket.drops();
    socket.serverConnects();
    expect(socket.sent.map((request) => request.payload)).toEqual([
      DOCTOR_JOIN,
      DOCTOR_JOIN,
    ]);
  });

  it('does not join again after the server refused the join', async () => {
    const { socket, client, events } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    socket.lastSent().respond({ ok: false, error: 'room-full' });
    await settle();

    expect(ofType(events, 'join-failed')).toEqual([
      { type: 'join-failed', error: 'room-full' },
    ]);
    socket.drops();
    socket.serverConnects();
    expect(socket.sent).toHaveLength(1);
  });

  it.each([
    ['an ack the contracts do not allow', { ok: true, role: 'patient' }],
    ['an ack for the other role', { ok: true, role: 'doctor', patient: null }],
    ['an unknown error', { ok: false, error: 'boom' }],
    ['no ack data', undefined],
  ])(
    'turns %s into invalid-response and drops the connection',
    async (_, response) => {
      const { socket, client, events } = setup();
      client.join(PATIENT_JOIN);
      socket.serverConnects();
      socket.lastSent().respond(response);
      await settle();

      expect(ofType(events, 'join-failed')).toEqual([
        { type: 'join-failed', error: 'invalid-response' },
      ]);
      expect(ofType(events, 'joined')).toEqual([]);
      expect(socket.disconnectCalls).toBe(1);
      expect(client.getConnection()).toBe('idle');
    },
  );

  it('reports a timeout when the server does not acknowledge the join', async () => {
    const { socket, client, events } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    socket.lastSent().fail();
    await settle();
    expect(ofType(events, 'join-failed')).toEqual([
      { type: 'join-failed', error: 'timeout' },
    ]);
  });

  it('after a join timeout, the next join opens a new connection instead of reusing the old one', async () => {
    // The server may have bound the old connection before the ack was lost,
    // and it refuses a second join on a bound connection (forbidden).
    const { socket, client } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    socket.lastSent().fail();
    await settle();

    client.join(PATIENT_JOIN);
    expect(socket.connectCalls).toBe(2);
    expect(socket.sent).toHaveLength(1);

    socket.serverConnects();
    expect(socket.sent).toHaveLength(2);
  });

  it('a join() called from the failure listener already uses a new connection', async () => {
    const { socket, client } = setup();
    client.on((event) => {
      if (event.type === 'join-failed') {
        client.join(PATIENT_JOIN);
      }
    });
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    socket.lastSent().fail();
    await settle();

    expect(socket.connectCalls).toBe(2);
    expect(socket.sent).toHaveLength(1);
    socket.serverConnects();
    expect(socket.sent).toHaveLength(2);
  });

  it('never reports reconnecting when it dropped the connection itself', async () => {
    const { socket, client, events } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    socket.lastSent().fail();
    await settle();
    client.join(PATIENT_JOIN);

    expect(ofType(events, 'connection').map((e) => e.connection)).toEqual([
      'connecting',
      'connected',
      'idle',
      'connecting',
    ]);
  });

  it('keeps the connection after a join the server refused', async () => {
    const { socket, client } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    socket.lastSent().respond({ ok: false, error: 'room-full' });
    await settle();
    expect(socket.disconnectCalls).toBe(0);
    expect(client.getConnection()).toBe('connected');

    client.join(PATIENT_JOIN);
    expect(socket.connectCalls).toBe(1);
    expect(socket.sent).toHaveLength(2);
  });

  it('when the connection drops before the ack, joins again on the next connection without an error', async () => {
    const { socket, client, events } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    const firstJoin = socket.lastSent();
    socket.drops();
    firstJoin.fail();
    await settle();
    expect(ofType(events, 'join-failed')).toEqual([]);

    socket.serverConnects();
    expect(socket.sent).toHaveLength(2);
  });

  it('ignores the answer to an older join', async () => {
    const { socket, client, events } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    const older = socket.lastSent();
    client.join(PATIENT_JOIN);
    older.respond({ ok: false, error: 'room-full' });
    await settle();
    expect(ofType(events, 'join-failed')).toEqual([]);
  });

  it('refuses an invalid join locally, without sending it', () => {
    const { socket, client, events } = setup();
    client.join({ ...PATIENT_JOIN, displayName: '   ' });
    expect(ofType(events, 'join-failed')).toEqual([
      { type: 'join-failed', error: 'invalid-payload' },
    ]);
    expect(socket.connectCalls).toBe(0);
    expect(socket.sent).toHaveLength(0);
  });

  it('validates the server events and reports the invalid ones', () => {
    const { socket, client, events } = setup();
    client.join(DOCTOR_JOIN);
    socket.serverConnects();

    socket.fire('lobby:patient-waiting', { patientName: 'Maria Exemplo' });
    socket.fire('lobby:patient-waiting', { patientName: '' });
    socket.fire('lobby:patient-returned', { patientName: 'Maria Exemplo' });
    socket.fire('peer:left', { reason: 'disconnected' });
    socket.fire('peer:left', { reason: 'gone', extra: true });
    socket.fire('lobby:admitted', {});
    socket.fire('lobby:admitted', { unexpected: 1 });

    expect(events.filter((event) => event.type !== 'connection')).toEqual([
      { type: 'patient-waiting', patientName: 'Maria Exemplo' },
      { type: 'invalid-message', event: 'lobby:patient-waiting' },
      { type: 'patient-returned', patientName: 'Maria Exemplo' },
      { type: 'peer-left', reason: 'disconnected' },
      { type: 'invalid-message', event: 'peer:left' },
      { type: 'admitted' },
      { type: 'invalid-message', event: 'lobby:admitted' },
    ]);
  });

  it('after lobby:denied, reports it and never joins again', async () => {
    const { socket, client, events } = setup();
    client.join(PATIENT_JOIN);
    socket.serverConnects();
    socket.lastSent().respond({
      ok: true,
      role: 'patient',
      participantToken: TOKEN,
      status: 'waiting',
    });
    await settle();

    socket.fire('lobby:denied', {});
    socket.drops('io server disconnect');
    expect(ofType(events, 'denied')).toHaveLength(1);
    expect(client.getConnection()).toBe('disconnected');

    socket.serverConnects();
    expect(socket.sent).toHaveLength(1);
  });

  it('reports disconnected when the server closes the connection or Socket.IO gives up', () => {
    const { socket, client } = setup();
    client.join(PATIENT_JOIN);
    socket.fire('connect_error', new Error('refused'));
    expect(client.getConnection()).toBe('connecting');

    socket.serverConnects();
    socket.drops('io server disconnect');
    expect(client.getConnection()).toBe('disconnected');

    socket.active = false;
    socket.fire('connect_error', new Error('refused'));
    expect(client.getConnection()).toBe('disconnected');
  });

  describe('admit and deny', () => {
    it.each(['admit', 'deny'] as const)(
      '%s sends the consultation id and resolves with the ack',
      async (decision) => {
        const { socket, client } = setup();
        client.join(DOCTOR_JOIN);
        socket.serverConnects();

        const result = client[decision](CONSULTATION_ID);
        expect(socket.lastSent()).toMatchObject({
          event: decision === 'admit' ? 'lobby:admit' : 'lobby:deny',
          payload: { consultationId: CONSULTATION_ID },
          timeoutMs: ACK_TIMEOUT_MS,
        });
        socket.lastSent().respond({ ok: true });
        await expect(result).resolves.toEqual({ ok: true });
      },
    );

    it('resolves with the server refusal', async () => {
      const { socket, client } = setup();
      client.join(DOCTOR_JOIN);
      socket.serverConnects();
      const result = client.admit(CONSULTATION_ID);
      socket.lastSent().respond({ ok: false, error: 'not-admitted' });
      await expect(result).resolves.toEqual({
        ok: false,
        error: 'not-admitted',
      });
    });

    it('resolves with invalid-response for an ack the contracts do not allow', async () => {
      const { socket, client } = setup();
      client.join(DOCTOR_JOIN);
      socket.serverConnects();
      const result = client.deny(CONSULTATION_ID);
      socket.lastSent().respond({ ok: 'yes' });
      await expect(result).resolves.toEqual({
        ok: false,
        error: 'invalid-response',
      });
    });

    it('resolves with timeout when there is no ack', async () => {
      const { socket, client } = setup();
      client.join(DOCTOR_JOIN);
      socket.serverConnects();
      const result = client.admit(CONSULTATION_ID);
      socket.lastSent().fail();
      await expect(result).resolves.toEqual({ ok: false, error: 'timeout' });
    });

    it('does not send while disconnected', async () => {
      const { socket, client } = setup();
      client.join(DOCTOR_JOIN);
      await expect(client.admit(CONSULTATION_ID)).resolves.toEqual({
        ok: false,
        error: 'disconnected',
      });
      expect(socket.sent).toHaveLength(0);
    });
  });

  describe('close', () => {
    it('removes every listener and disconnects', async () => {
      const { socket, client, events } = setup();
      client.join(PATIENT_JOIN);
      socket.serverConnects();
      const pendingJoin = socket.lastSent();
      expect(socket.listenerCount()).toBeGreaterThan(0);

      const before = events.length;
      client.close();
      expect(socket.listenerCount()).toBe(0);
      expect(socket.disconnectCalls).toBe(1);

      pendingJoin.respond({
        ok: true,
        role: 'patient',
        participantToken: TOKEN,
        status: 'waiting',
      });
      await settle();
      expect(events).toHaveLength(before);

      client.join(PATIENT_JOIN);
      client.close();
      expect(socket.connectCalls).toBe(1);
      expect(socket.disconnectCalls).toBe(1);
    });

    it('stops calling unsubscribed listeners', () => {
      const { socket, client } = setup();
      const listener = vi.fn();
      const unsubscribe = client.on(listener);
      unsubscribe();
      client.join(PATIENT_JOIN);
      socket.serverConnects();
      expect(listener).not.toHaveBeenCalled();
    });
  });
});
