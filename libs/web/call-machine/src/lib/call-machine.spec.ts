import { createActor } from 'xstate';
import {
  FakeLocalMedia,
  FakeSignalingClient,
  createFakePeerSessions,
} from '../testing.js';
import { CALL_STATES } from './call-states.js';
import { callMachine, type CallInput } from './call-machine.js';
import type { SignalingClientEvent } from './signaling-client.js';

const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const DOCTOR_KEY = 'd'.repeat(43);
const TOKEN = 't'.repeat(43);
const BASE_URL = 'http://signaling.test';

/** GET /ice-servers answering an empty list at once. */
const iceServersFetch = (() =>
  Promise.resolve(
    new Response(JSON.stringify({ iceServers: [] }), { status: 200 }),
  )) as unknown as typeof fetch;

interface DependencyOptions {
  throws?: boolean;
  fetch?: typeof fetch;
}

function dependencies(options: DependencyOptions = {}) {
  const peers = createFakePeerSessions(options);
  const media = new FakeLocalMedia();
  return {
    peers,
    media,
    deps: {
      baseUrl: BASE_URL,
      localMedia: media,
      createPeerSession: peers.factory,
      fetch: options.fetch ?? iceServersFetch,
    },
  };
}

function startPatient(
  participantToken?: string,
  options: DependencyOptions = {},
) {
  const client = new FakeSignalingClient();
  const { peers, media, deps } = dependencies(options);
  const input: CallInput = {
    role: 'patient',
    client,
    consultationId: CONSULTATION_ID,
    ...(participantToken ? { participantToken } : {}),
    ...deps,
  };
  const actor = createActor(callMachine, { input });
  actor.start();
  return { client, actor, peers, media };
}

function startDoctor(options: { throws?: boolean } = {}) {
  const client = new FakeSignalingClient();
  const { peers, media, deps } = dependencies(options);
  const actor = createActor(callMachine, {
    input: {
      role: 'doctor',
      client,
      consultationId: CONSULTATION_ID,
      displayName: 'Dra. Exemplo',
      doctorKey: DOCTOR_KEY,
      ...deps,
    },
  });
  actor.start();
  return { client, actor, peers, media };
}

const decisionsOf = (client: FakeSignalingClient) =>
  client.requests.filter(
    (request) => request.type === 'admit' || request.type === 'deny',
  );

const patientJoined = (
  status: 'waiting' | 'admitted' = 'waiting',
): SignalingClientEvent => ({
  type: 'joined',
  ack: { ok: true, role: 'patient', participantToken: TOKEN, status },
});

const doctorJoined = (
  patient: { name: string; status: 'waiting' | 'admitted' } | null,
): SignalingClientEvent => ({
  type: 'joined',
  ack: { ok: true, role: 'doctor', patient },
});

function patientInLobby() {
  const started = startPatient();
  started.actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
  started.client.emit(patientJoined());
  return started;
}

function doctorWithWaitingPatient() {
  const started = startDoctor();
  started.client.emit(doctorJoined(null));
  started.client.emit({
    type: 'patient-waiting',
    patientName: 'Maria Exemplo',
  });
  return started;
}

describe('callMachine', () => {
  it('uses only states from CALL_STATES', () => {
    const states = Object.keys(callMachine.root.states);
    expect(states).toEqual([
      'preCall',
      'lobby',
      'connecting',
      'connected',
      'reconnecting',
      'denied',
      'ended',
    ]);
    for (const state of states) {
      expect(CALL_STATES).toContain(state);
    }
    for (const state of Object.values(callMachine.root.states)) {
      expect(Object.keys(state.states)).toEqual([]);
    }
  });

  describe('patient', () => {
    it('starts in preCall without joining', () => {
      const { client, actor } = startPatient();
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(client.joins).toEqual([]);
    });

    it('preCall → lobby on JOIN, sending the name and the saved token', () => {
      const { client, actor } = startPatient(TOKEN);
      actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
      expect(actor.getSnapshot().value).toBe('lobby');
      expect(client.joins).toEqual([
        {
          consultationId: CONSULTATION_ID,
          role: 'patient',
          displayName: 'Maria Exemplo',
          participantToken: TOKEN,
        },
      ]);
    });

    it('stays in lobby while waiting and keeps the token to persist', () => {
      const { actor } = patientInLobby();
      expect(actor.getSnapshot().value).toBe('lobby');
      expect(actor.getSnapshot().context.participantToken).toBe(TOKEN);
    });

    it('lobby → connecting when admitted', () => {
      const { client, actor } = patientInLobby();
      client.emit({ type: 'admitted' });
      expect(actor.getSnapshot().value).toBe('connecting');
    });

    it('lobby → connecting when coming back already admitted', () => {
      const { client, actor } = startPatient(TOKEN);
      actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
      client.emit(patientJoined('admitted'));
      expect(actor.getSnapshot().value).toBe('connecting');
    });

    it('lobby → denied, a final state that closes the client', () => {
      const { client, actor } = patientInLobby();
      client.emit({ type: 'denied' });
      expect(actor.getSnapshot().value).toBe('denied');
      expect(actor.getSnapshot().status).toBe('done');
      expect(client.closeCalls).toBe(1);
      expect(client.listenerCount()).toBe(0);
    });

    it.each(['not-found', 'room-full', 'forbidden', 'timeout'] as const)(
      'lobby → preCall with the error when the join fails (%s)',
      (error) => {
        const { client, actor } = startPatient();
        actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
        client.emit({ type: 'join-failed', error });
        expect(actor.getSnapshot().value).toBe('preCall');
        expect(actor.getSnapshot().context.error).toBe(error);
      },
    );

    it('JOIN after an error clears it and tries again', () => {
      const { client, actor } = startPatient();
      actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
      client.emit({ type: 'join-failed', error: 'room-full' });
      actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
      expect(actor.getSnapshot().value).toBe('lobby');
      expect(actor.getSnapshot().context.error).toBeNull();
      expect(client.joins).toHaveLength(2);
    });

    it('ignores events that do not belong to its state or role', () => {
      const { client, actor } = startPatient();
      client.emit({ type: 'admitted' });
      client.emit({ type: 'denied' });
      actor.send({ type: 'ADMIT' });
      actor.send({ type: 'DENY' });
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(decisionsOf(client)).toEqual([]);

      actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
      actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
      client.emit({ type: 'patient-waiting', patientName: 'Outra Pessoa' });
      expect(actor.getSnapshot().value).toBe('lobby');
      expect(client.joins).toHaveLength(1);
      expect(actor.getSnapshot().context.patient).toBeNull();

      client.emit({ type: 'admitted' });
      client.emit({ type: 'denied' });
      expect(actor.getSnapshot().value).toBe('connecting');
    });
  });

  describe('doctor', () => {
    it('joins with the doctor key from preCall', () => {
      const { client, actor } = startDoctor();
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(client.joins).toEqual([
        {
          consultationId: CONSULTATION_ID,
          role: 'doctor',
          displayName: 'Dra. Exemplo',
          doctorKey: DOCTOR_KEY,
        },
      ]);
    });

    it('keeps the waiting patient in the context, staying in preCall', () => {
      const { actor } = doctorWithWaitingPatient();
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(actor.getSnapshot().context.patient).toEqual({
        name: 'Maria Exemplo',
        status: 'waiting',
      });
    });

    it('sees a patient who was waiting before the doctor joined', () => {
      const { client, actor } = startDoctor();
      client.emit(doctorJoined({ name: 'Maria Exemplo', status: 'waiting' }));
      expect(actor.getSnapshot().context.patient).toEqual({
        name: 'Maria Exemplo',
        status: 'waiting',
      });
    });

    it('preCall → connecting after the server accepts ADMIT', async () => {
      const { client, actor } = doctorWithWaitingPatient();
      actor.send({ type: 'ADMIT' });
      expect(decisionsOf(client)).toEqual([
        { type: 'admit', consultationId: CONSULTATION_ID },
      ]);
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(actor.getSnapshot().context.pendingDecision).toBe('admit');

      await client.answerDecision({ ok: true });
      expect(actor.getSnapshot().value).toBe('connecting');
      expect(actor.getSnapshot().context.patient).toEqual({
        name: 'Maria Exemplo',
        status: 'admitted',
      });
      expect(actor.getSnapshot().context.pendingDecision).toBeNull();
    });

    it('stays in preCall with the error when ADMIT is refused', async () => {
      const { client, actor } = doctorWithWaitingPatient();
      actor.send({ type: 'ADMIT' });
      await client.answerDecision({ ok: false, error: 'not-admitted' });
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(actor.getSnapshot().context.error).toBe('not-admitted');
      expect(actor.getSnapshot().context.pendingDecision).toBeNull();
    });

    it('DENY removes the patient after the server accepts it', async () => {
      const { client, actor } = doctorWithWaitingPatient();
      actor.send({ type: 'DENY' });
      expect(decisionsOf(client)).toEqual([
        { type: 'deny', consultationId: CONSULTATION_ID },
      ]);
      await client.answerDecision({ ok: true });
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(actor.getSnapshot().context.patient).toBeNull();
    });

    it('ignores ADMIT and DENY without a waiting patient or with a decision pending', () => {
      const { client, actor } = startDoctor();
      actor.send({ type: 'ADMIT' });
      actor.send({ type: 'DENY' });
      expect(decisionsOf(client)).toEqual([]);

      client.emit({ type: 'patient-waiting', patientName: 'Maria Exemplo' });
      actor.send({ type: 'ADMIT' });
      actor.send({ type: 'ADMIT' });
      actor.send({ type: 'DENY' });
      expect(decisionsOf(client)).toHaveLength(1);
    });

    it('ignores patient-only events', () => {
      const { client, actor } = startDoctor();
      actor.send({ type: 'JOIN', displayName: 'Outra Pessoa' });
      client.emit({ type: 'admitted' });
      client.emit({ type: 'denied' });
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(client.joins).toHaveLength(1);
    });

    it('drops the patient when they leave the waiting room', () => {
      const { client, actor } = doctorWithWaitingPatient();
      client.emit({ type: 'peer-left', reason: 'disconnected' });
      expect(actor.getSnapshot().context.patient).toBeNull();
    });

    it('goes to connecting when the join shows the patient already admitted (page reload)', () => {
      const { client, actor } = startDoctor();
      client.emit(doctorJoined({ name: 'Maria Exemplo', status: 'admitted' }));
      expect(actor.getSnapshot().value).toBe('connecting');
    });

    it('keeps the patient during connecting when their signaling drops and returns', async () => {
      const { client, actor } = doctorWithWaitingPatient();
      actor.send({ type: 'ADMIT' });
      await client.answerDecision({ ok: true });
      client.emit({ type: 'peer-left', reason: 'disconnected' });
      expect(actor.getSnapshot().context.patient).toEqual({
        name: 'Maria Exemplo',
        status: 'admitted',
      });
      expect(actor.getSnapshot().context.peerSignalingConnected).toBe(false);
      client.emit({ type: 'patient-returned', patientName: 'Maria Exemplo' });
      expect(actor.getSnapshot().context.peerSignalingConnected).toBe(true);
      expect(actor.getSnapshot().context.patient).toEqual({
        name: 'Maria Exemplo',
        status: 'admitted',
      });
    });

    it('keeps a refused join in the context', () => {
      const { client, actor } = startDoctor();
      client.emit({ type: 'join-failed', error: 'forbidden' });
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(actor.getSnapshot().context.error).toBe('forbidden');
    });
  });

  describe('context shared by both roles', () => {
    it('joined is true only while the join is confirmed on the current connection', () => {
      const { client, actor } = startPatient();
      expect(actor.getSnapshot().context.joined).toBe(false);
      actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
      client.emit({ type: 'connection', connection: 'connected' });
      expect(actor.getSnapshot().context.joined).toBe(false);
      client.emit(patientJoined());
      expect(actor.getSnapshot().context.joined).toBe(true);

      client.emit({ type: 'connection', connection: 'reconnecting' });
      expect(actor.getSnapshot().context.joined).toBe(false);
      client.emit({ type: 'connection', connection: 'connected' });
      expect(actor.getSnapshot().context.joined).toBe(false);
      client.emit(patientJoined());
      expect(actor.getSnapshot().context.joined).toBe(true);

      client.emit({ type: 'join-failed', error: 'forbidden' });
      expect(actor.getSnapshot().context.joined).toBe(false);
    });

    it('joined follows the doctor join too', () => {
      const { client, actor } = startDoctor();
      client.emit(doctorJoined(null));
      expect(actor.getSnapshot().context.joined).toBe(true);
    });

    it('follows the connection state', () => {
      const { client, actor } = patientInLobby();
      expect(actor.getSnapshot().context.signalingConnection).toBe('idle');
      client.emit({ type: 'connection', connection: 'reconnecting' });
      expect(actor.getSnapshot().context.signalingConnection).toBe(
        'reconnecting',
      );
      expect(actor.getSnapshot().value).toBe('lobby');
      client.emit({ type: 'connection', connection: 'connected' });
      expect(actor.getSnapshot().context.signalingConnection).toBe('connected');
    });

    it('records an invalid server message as an error', () => {
      const { client, actor } = patientInLobby();
      client.emit({ type: 'invalid-message', event: 'lobby:admitted' });
      expect(actor.getSnapshot().context.error).toBe('invalid-response');
      expect(actor.getSnapshot().value).toBe('lobby');
    });
  });

  describe('HANG_UP', () => {
    const inPreCall = () => startPatient();
    const inLobby = () => patientInLobby();
    const doctorInPreCall = () => startDoctor();

    it.each([
      ['preCall', inPreCall],
      ['lobby', inLobby],
      ['preCall (doctor)', doctorInPreCall],
    ])('%s → ended, closing the client without call:end', (_, start) => {
      const { client, actor } = start();
      actor.send({ type: 'HANG_UP' });
      expect(actor.getSnapshot().value).toBe('ended');
      expect(actor.getSnapshot().status).toBe('done');
      expect(client.closeCalls).toBe(1);
      expect(client.listenerCount()).toBe(0);
      expect(client.sent('end-call')).toEqual([]);
      expect(actor.getSnapshot().context.endReason).toBe('local-hang-up');
    });

    it('does nothing in denied and ended, which are final', () => {
      const denied = patientInLobby();
      denied.client.emit({ type: 'denied' });
      denied.actor.send({ type: 'HANG_UP' });
      expect(denied.actor.getSnapshot().value).toBe('denied');

      const ended = startPatient();
      ended.actor.send({ type: 'HANG_UP' });
      ended.actor.send({ type: 'HANG_UP' });
      expect(ended.actor.getSnapshot().value).toBe('ended');
      expect(ended.client.closeCalls).toBe(1);
    });

    it('ignores the answer to a decision sent before hanging up', async () => {
      const { client, actor } = doctorWithWaitingPatient();
      actor.send({ type: 'ADMIT' });
      actor.send({ type: 'HANG_UP' });
      await client.answerDecision({ ok: true });
      expect(actor.getSnapshot().value).toBe('ended');
    });
  });

  it('stopping the actor closes the client', () => {
    const { client, actor } = doctorWithWaitingPatient();
    actor.stop();
    expect(client.closeCalls).toBe(1);
    expect(client.listenerCount()).toBe(0);
  });
  describe('the call', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

    const OFFER = {
      kind: 'description' as const,
      description: { type: 'offer' as const, sdp: 'v=0 offer' },
    };
    const candidate = (n: number) => ({
      kind: 'candidate' as const,
      candidate: { candidate: `candidate:${n} 1 udp 1 10.0.0.1 9 typ host` },
    });
    const signalEvent = (
      signal: ReturnType<typeof candidate> | typeof OFFER,
    ): SignalingClientEvent =>
      signal.kind === 'description'
        ? { type: 'signal-description', description: signal.description }
        : { type: 'signal-candidate', candidate: signal.candidate };

    /** Admitted, with the ICE servers still being fetched. */
    function patientAdmitted(options: DependencyOptions = {}) {
      const started = startPatient(undefined, options);
      started.actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
      started.client.emit(patientJoined());
      started.client.emit({ type: 'admitted' });
      return started;
    }

    async function patientConnecting(options: { throws?: boolean } = {}) {
      const started = patientAdmitted(options);
      await tick();
      return started;
    }

    /** The doctor reloaded with the patient admitted: straight to connecting. */
    async function doctorConnecting() {
      const started = startDoctor();
      started.client.emit(
        doctorJoined({ name: 'Maria Exemplo', status: 'admitted' }),
      );
      await tick();
      return started;
    }

    async function connectedCall(role: 'patient' | 'doctor' = 'patient') {
      const started =
        role === 'patient'
          ? await patientConnecting()
          : await doctorConnecting();
      started.peers.latest().setState('connected');
      return started;
    }

    async function reconnectingCall() {
      const started = await connectedCall();
      started.peers.latest().setState('disconnected');
      return started;
    }

    const callStates = [
      ['connecting', () => patientConnecting()],
      ['connected', () => connectedCall()],
      ['reconnecting', () => reconnectingCall()],
    ] as const;

    describe('peer session', () => {
      it('patient: polite, never starts (only answers)', async () => {
        const { peers } = await patientConnecting();
        expect(peers.sessions).toHaveLength(1);
        expect(peers.latest().options.polite).toBe(true);
        expect(peers.latest().startCalls).toBe(0);
      });

      it('doctor: impolite, starts once (makes the offer)', async () => {
        const { peers } = await doctorConnecting();
        expect(peers.latest().options.polite).toBe(false);
        expect(peers.latest().startCalls).toBe(1);
      });

      it('doctor after ADMIT: same session rules', async () => {
        const { client, actor, peers } = doctorWithWaitingPatient();
        actor.send({ type: 'ADMIT' });
        await client.answerDecision({ ok: true });
        await tick();
        expect(actor.getSnapshot().value).toBe('connecting');
        expect(peers.latest().options.polite).toBe(false);
        expect(peers.latest().startCalls).toBe(1);
      });

      it('asks the ICE servers with the role credential and passes them on', async () => {
        const headers: unknown[] = [];
        const turn = { urls: 'turn:relay.example.com:3478' };
        const client = new FakeSignalingClient();
        const { peers, deps } = dependencies();
        const actor = createActor(callMachine, {
          input: {
            role: 'patient',
            client,
            consultationId: CONSULTATION_ID,
            ...deps,
            iceTransportPolicy: 'relay',
            fetch: ((_: unknown, init?: RequestInit) => {
              headers.push(init?.headers);
              return Promise.resolve(
                new Response(JSON.stringify({ iceServers: [turn] })),
              );
            }) as unknown as typeof fetch,
          },
        });
        actor.start();
        actor.send({ type: 'JOIN', displayName: 'Maria Exemplo' });
        client.emit(patientJoined());
        client.emit({ type: 'admitted' });
        await tick();
        expect(headers).toEqual([{ Authorization: `Bearer ${TOKEN}` }]);
        expect(peers.latest().options.iceServers).toEqual([turn]);
        expect(peers.latest().options.iceTransportPolicy).toBe('relay');
        expect(actor.getSnapshot().context.iceFallbackReason).toBeNull();
      });

      it('falls back to STUN and keeps the reason, without the credential', async () => {
        const client = new FakeSignalingClient();
        const { peers, deps } = dependencies();
        const actor = createActor(callMachine, {
          input: {
            role: 'doctor',
            client,
            consultationId: CONSULTATION_ID,
            displayName: 'Dra. Exemplo',
            doctorKey: DOCTOR_KEY,
            ...deps,
            fetch: (() =>
              Promise.resolve(
                new Response('{}', { status: 500 }),
              )) as unknown as typeof fetch,
          },
        });
        actor.start();
        client.emit(
          doctorJoined({ name: 'Maria Exemplo', status: 'admitted' }),
        );
        await tick();
        expect(actor.getSnapshot().context.iceFallbackReason).toBe('http-500');
        expect(peers.latest().options.iceServers).toEqual([
          { urls: 'stun:stun.cloudflare.com:3478' },
        ]);
        expect(
          JSON.stringify(actor.getSnapshot().context.iceFallbackReason),
        ).not.toContain(DOCTOR_KEY);
      });

      it('hands the local tracks to the session, and again on every change', async () => {
        const { peers, media } = await patientConnecting();
        const session = peers.latest();
        expect(session.tracks.at(-1)?.audio?.id).toBe('mic-1');
        expect(session.tracks.at(-1)?.video?.id).toBe('camera-1');
        media.setCameraOn(false);
        expect(session.tracks.at(-1)?.video).toBeNull();
      });

      it('sends its signals through the signaling client', async () => {
        const { client, peers } = await doctorConnecting();
        await peers.latest().options.sendSignal(OFFER);
        await peers.latest().options.sendSignal(candidate(1));
        expect(client.sent('description')).toEqual([
          { type: 'description', description: OFFER.description },
        ]);
        expect(client.sent('candidate')).toHaveLength(1);
      });

      it('a refused signal rejects, so the session reports signal-send-failed', async () => {
        const { client, peers } = await doctorConnecting();
        client.signalResult = { ok: false, error: 'not-admitted' };
        await expect(peers.latest().options.sendSignal(OFFER)).rejects.toThrow(
          'not-admitted',
        );
      });

      it('is created once: no transition comes back to connecting', async () => {
        const { client, peers } = await connectedCall('doctor');
        client.emit({ type: 'patient-returned', patientName: 'Maria Exemplo' });
        client.emit(
          doctorJoined({ name: 'Maria Exemplo', status: 'admitted' }),
        );
        peers.latest().setState('disconnected');
        peers.latest().setState('connected');
        expect(peers.sessions).toHaveLength(1);
        expect(peers.latest().startCalls).toBe(1);
      });
    });

    describe('signals from the other side', () => {
      it('queues signals that arrive before the session and delivers them in order', async () => {
        const started = patientAdmitted();
        started.client.emit(signalEvent(OFFER));
        started.client.emit(signalEvent(candidate(1)));
        expect(started.peers.sessions).toHaveLength(0);
        await tick();
        expect(started.peers.latest().signals).toEqual([OFFER, candidate(1)]);
      });

      it('passes signals straight to an existing session', async () => {
        const { client, peers } = await connectedCall();
        client.emit(signalEvent(candidate(7)));
        expect(peers.latest().signals).toEqual([candidate(7)]);
      });

      it('accepts 50 queued signals', async () => {
        const started = patientAdmitted();
        for (let n = 0; n < 50; n += 1) {
          started.client.emit(signalEvent(candidate(n)));
        }
        await tick();
        expect(started.actor.getSnapshot().value).toBe('connecting');
        expect(started.peers.latest().signals).toHaveLength(50);
      });

      it('ends with connect-failed when the 51st signal arrives before the session', async () => {
        const started = patientAdmitted();
        for (let n = 0; n < 51; n += 1) {
          started.client.emit(signalEvent(candidate(n)));
        }
        const { value, context } = started.actor.getSnapshot();
        expect(value).toBe('ended');
        expect(context.endReason).toBe('connect-failed');
        expect(context.peerError).toBe('signal-queue-overflow');
        expect(started.client.sent('end-call')).toEqual([
          { type: 'end-call', duration: 0, reason: 'connect-failed' },
        ]);
        await tick();
        expect(started.peers.sessions).toHaveLength(0);
      });

      it.each([
        ['preCall', () => startPatient()],
        ['lobby', () => patientInLobby()],
      ])('ignores signals in %s', async (state, start) => {
        const { client, actor, peers } = start();
        client.emit(signalEvent(OFFER));
        await tick();
        expect(peers.sessions).toHaveLength(0);
        expect(actor.getSnapshot().value).toBe(state);
      });

      it('ignores signals in ended', async () => {
        const { client, actor, peers } = await connectedCall();
        client.emit({ type: 'call-ended', end: { duration: 1 } });
        client.emit(signalEvent(candidate(1)));
        expect(actor.getSnapshot().value).toBe('ended');
        expect(peers.latest().signals).toEqual([]);
      });
    });

    describe('connecting', () => {
      it('→ connected when the connection is up, remembering when', async () => {
        const { actor, peers } = await patientConnecting();
        peers.latest().setState('connected');
        expect(actor.getSnapshot().value).toBe('connected');
        expect(actor.getSnapshot().context.connectedAt).toBe(Date.now());
      });

      it.each(['new', 'connecting', 'disconnected'] as const)(
        'stays on %s',
        async (state) => {
          const { actor, peers } = await patientConnecting();
          peers.latest().setState(state);
          expect(actor.getSnapshot().value).toBe('connecting');
        },
      );

      it('→ ended with connect-failed when the connection fails', async () => {
        const { actor, client, peers } = await patientConnecting();
        peers.latest().setState('failed');
        expect(actor.getSnapshot().value).toBe('ended');
        expect(actor.getSnapshot().context.endReason).toBe('connect-failed');
        expect(client.sent('end-call')).toEqual([
          { type: 'end-call', duration: 0, reason: 'connect-failed' },
        ]);
      });

      it('→ ended with connect-failed after 30 s without connecting', async () => {
        const { actor, client } = await patientConnecting();
        await tick(29_999);
        expect(actor.getSnapshot().value).toBe('connecting');
        await tick(1);
        expect(actor.getSnapshot().value).toBe('ended');
        expect(actor.getSnapshot().context.endReason).toBe('connect-failed');
        expect(client.sent('end-call')).toEqual([
          { type: 'end-call', duration: 0, reason: 'connect-failed' },
        ]);
      });

      it('→ ended with connect-failed when the browser cannot create the connection', async () => {
        const { actor, client } = await patientConnecting({ throws: true });
        expect(actor.getSnapshot().value).toBe('ended');
        expect(actor.getSnapshot().context.peerError).toBe(
          'session-unavailable',
        );
        expect(client.sent('end-call')).toEqual([
          { type: 'end-call', duration: 0, reason: 'connect-failed' },
        ]);
      });
    });

    describe('connected and reconnecting', () => {
      it.each(['disconnected', 'failed'] as const)(
        'connected → reconnecting on %s',
        async (state) => {
          const { actor, peers } = await connectedCall();
          peers.latest().setState(state);
          expect(actor.getSnapshot().value).toBe('reconnecting');
        },
      );

      it('reconnecting → connected when the browser recovers, keeping the start time', async () => {
        const { actor, peers } = await reconnectingCall();
        const connectedAt = actor.getSnapshot().context.connectedAt;
        await tick(5_000);
        peers.latest().setState('connected');
        expect(actor.getSnapshot().value).toBe('connected');
        expect(actor.getSnapshot().context.connectedAt).toBe(connectedAt);
      });

      it('reconnecting → ended with connection-lost after 30 s, sending the duration', async () => {
        const { actor, client, peers } = await connectedCall();
        await tick(65_000);
        peers.latest().setState('disconnected');
        await tick(29_999);
        expect(actor.getSnapshot().value).toBe('reconnecting');
        await tick(1);
        expect(actor.getSnapshot().value).toBe('ended');
        expect(actor.getSnapshot().context.endReason).toBe('connection-lost');
        expect(client.sent('end-call')).toEqual([
          { type: 'end-call', duration: 95, reason: 'connection-lost' },
        ]);
      });

      it('the reconnecting deadline counts from the first drop, whatever the connection does meanwhile', async () => {
        const { actor, peers } = await reconnectingCall();
        await tick(10_000);
        peers.latest().setState('failed');
        await tick(10_000);
        peers.latest().setState('connecting');
        peers.latest().setState('new');
        peers.latest().setState('disconnected');
        await tick(10_000);
        expect(actor.getSnapshot().value).toBe('ended');
      });

      it('a new drop after recovering gets a full 30 s again', async () => {
        const { actor, peers } = await reconnectingCall();
        await tick(29_000);
        peers.latest().setState('connected');
        peers.latest().setState('disconnected');
        await tick(29_000);
        expect(actor.getSnapshot().value).toBe('reconnecting');
        await tick(1_000);
        expect(actor.getSnapshot().value).toBe('ended');
      });

      it('a failed offer in reconnecting only goes to the context', async () => {
        const { actor, peers } = await reconnectingCall();
        peers.latest().options.onError?.({
          kind: 'negotiation-failed',
          cause: new Error('setRemoteDescription failed'),
        });
        expect(actor.getSnapshot().value).toBe('reconnecting');
        expect(actor.getSnapshot().context.peerError).toBe(
          'negotiation-failed',
        );
      });

      it('keeps the remote stream, the same object for the whole call', async () => {
        const { actor, peers } = await connectedCall();
        const stream = { id: 'remote' } as unknown as MediaStream;
        peers.latest().options.onRemoteStream?.(stream);
        peers.latest().setState('disconnected');
        peers.latest().setState('connected');
        expect(actor.getSnapshot().context.remoteStream).toBe(stream);
      });
    });

    describe('the other side ends the call', () => {
      it.each([
        ['hang-up', 'remote-hang-up'],
        [undefined, 'remote-hang-up'],
        ['connection-lost', 'connection-lost'],
        ['connect-failed', 'connect-failed'],
      ] as const)('call:ended with %s → %s', async (reason, endReason) => {
        for (const [, start] of callStates) {
          const { actor, client } = await start();
          client.emit({
            type: 'call-ended',
            end:
              reason === undefined ? { duration: 3 } : { duration: 3, reason },
          });
          expect(actor.getSnapshot().value).toBe('ended');
          expect(actor.getSnapshot().context.endReason).toBe(endReason);
          // Who received call:ended does not send call:end back.
          expect(client.sent('end-call')).toEqual([]);
          expect(client.closeCalls).toBe(1);
        }
      });
    });

    describe('HANG_UP during the call', () => {
      it('from connecting sends call:end with duration 0', async () => {
        const { actor, client } = await patientConnecting();
        actor.send({ type: 'HANG_UP' });
        expect(actor.getSnapshot().value).toBe('ended');
        expect(actor.getSnapshot().context.endReason).toBe('local-hang-up');
        expect(client.sent('end-call')).toEqual([
          { type: 'end-call', duration: 0, reason: 'hang-up' },
        ]);
      });

      it.each([
        ['connected', false],
        ['reconnecting', true],
      ])(
        'from %s sends call:end with the seconds since connected',
        async (state, drop) => {
          const { actor, client, peers } = await connectedCall();
          await tick(55_400);
          if (drop) {
            peers.latest().setState('disconnected');
          }
          await tick(10_000);
          expect(actor.getSnapshot().value).toBe(state);
          actor.send({ type: 'HANG_UP' });
          expect(actor.getSnapshot().context.endReason).toBe('local-hang-up');
          expect(client.sent('end-call')).toEqual([
            { type: 'end-call', duration: 65, reason: 'hang-up' },
          ]);
        },
      );
    });

    describe('closing at the end', () => {
      const endings = [
        [
          'HANG_UP',
          async () => {
            const started = await connectedCall();
            started.actor.send({ type: 'HANG_UP' });
            return started;
          },
        ],
        [
          'the connecting deadline',
          async () => {
            const started = await patientConnecting();
            await tick(30_000);
            return started;
          },
        ],
        [
          'a failed connection',
          async () => {
            const started = await patientConnecting();
            started.peers.latest().setState('failed');
            return started;
          },
        ],
        ['a browser without WebRTC', () => patientConnecting({ throws: true })],
        [
          'the reconnecting deadline',
          async () => {
            const started = await reconnectingCall();
            await tick(30_000);
            return started;
          },
        ],
      ] as const;

      it.each(endings)(
        '%s: call:end goes out before the client closes, which waits for the ack',
        async (_, end) => {
          const { client } = await end();
          expect(client.log.at(-1)).toBe('end-call');
          expect(client.closeCalls).toBe(0);
          await client.answer('end-call', { ok: true });
          expect(client.log.slice(-2)).toEqual(['end-call', 'close']);
        },
      );

      it('closes the client after 2 s when call:end is not answered', async () => {
        const { actor, client } = await connectedCall();
        actor.send({ type: 'HANG_UP' });
        await tick(1_999);
        expect(client.closeCalls).toBe(0);
        await tick(1);
        expect(client.closeCalls).toBe(1);
      });

      it('ended closes the session and stops listening to the local media, without stopping it', async () => {
        const { actor, client, peers, media } = await connectedCall();
        actor.send({ type: 'HANG_UP' });
        await client.answer('end-call', { ok: true });
        expect(peers.latest().closeCalls).toBe(1);
        expect(media.listenerCount()).toBe(0);
        expect(media.stopCalls).toBe(0);
        expect(client.listenerCount()).toBe(0);
      });

      it('stopping the actor mid-call (reload) closes everything without call:end', async () => {
        const { actor, client, peers, media } = await connectedCall();
        actor.stop();
        expect(client.sent('end-call')).toEqual([]);
        expect(client.closeCalls).toBe(1);
        expect(peers.latest().closeCalls).toBe(1);
        expect(media.stopCalls).toBe(0);
      });

      it('stopping the actor while the ICE servers are fetched creates no session', async () => {
        const started = patientAdmitted();
        started.actor.stop();
        await tick();
        expect(started.peers.sessions).toHaveLength(0);
      });

      it('stopping the actor aborts a pending GET /ice-servers', async () => {
        let request: RequestInit | undefined;
        const pendingFetch = ((_url: string, init?: RequestInit) => {
          request = init;
          return new Promise<Response>(() => undefined);
        }) as unknown as typeof fetch;
        const started = patientAdmitted({ fetch: pendingFetch });
        await tick();
        expect(request?.signal?.aborted).toBe(false);
        started.actor.stop();
        expect(request?.signal?.aborted).toBe(true);
        await tick();
        expect(started.peers.sessions).toHaveLength(0);
      });
    });

    describe('the other side during the call', () => {
      it.each(callStates)(
        'peer:left in %s only marks their signaling as down',
        async (state, start) => {
          const { actor, client } = await start();
          client.emit({ type: 'peer-left', reason: 'disconnected' });
          expect(actor.getSnapshot().value).toBe(state);
          expect(actor.getSnapshot().context.peerSignalingConnected).toBe(
            false,
          );
        },
      );

      it('peer:left for the doctor in the call keeps the patient', async () => {
        const { actor, client } = await connectedCall('doctor');
        client.emit({ type: 'peer-left', reason: 'disconnected' });
        expect(actor.getSnapshot().value).toBe('connected');
        expect(actor.getSnapshot().context.patient).toEqual({
          name: 'Maria Exemplo',
          status: 'admitted',
        });
        expect(actor.getSnapshot().context.peerSignalingConnected).toBe(false);
      });

      it('a signal from the other side marks their signaling as up again', async () => {
        const { actor, client } = await connectedCall();
        client.emit({ type: 'peer-left', reason: 'disconnected' });
        client.emit(signalEvent(candidate(1)));
        expect(actor.getSnapshot().context.peerSignalingConnected).toBe(true);
      });

      it.each([
        ['connected', () => connectedCall()],
        ['reconnecting', () => reconnectingCall()],
      ])(
        'JOINED admitted in %s does not go back to connecting',
        async (state, start) => {
          const { actor, client, peers } = await start();
          client.emit(patientJoined('admitted'));
          expect(actor.getSnapshot().value).toBe(state);
          expect(peers.sessions).toHaveLength(1);
        },
      );

      it('JOINED admitted in connecting stays without a second session', async () => {
        const { actor, client, peers } = await patientConnecting();
        client.emit(patientJoined('admitted'));
        await tick();
        expect(actor.getSnapshot().value).toBe('connecting');
        expect(peers.sessions).toHaveLength(1);
      });

      it.each(callStates)(
        'waiting-room events in %s do not change the state',
        async (state, start) => {
          const { actor, client } = await start();
          client.emit({ type: 'patient-waiting', patientName: 'Outra Pessoa' });
          client.emit({ type: 'denied' });
          client.emit({ type: 'admitted' });
          client.emit({ type: 'join-failed', error: 'forbidden' });
          expect(actor.getSnapshot().value).toBe(state);
          expect(actor.getSnapshot().context.patient).toBeNull();
        },
      );

      it.each(callStates)(
        'keeps the media state of the other side in %s',
        async (_, start) => {
          const { actor, client } = await start();
          client.emit({
            type: 'media-state',
            state: { audio: false, video: true },
          });
          expect(actor.getSnapshot().context.peerMediaState).toEqual({
            audio: false,
            video: true,
          });
        },
      );

      it('keeps the media state sent to a doctor who rejoined with the patient out', async () => {
        const { actor, client } = await connectedCall('doctor');
        client.emit(doctorJoined(null));
        client.emit({
          type: 'media-state',
          state: { audio: true, video: false },
        });
        expect(actor.getSnapshot().value).toBe('connected');
        expect(actor.getSnapshot().context.peerMediaState).toEqual({
          audio: true,
          video: false,
        });
      });
    });

    describe('events that do not belong to the state', () => {
      it('ignores call events in preCall and lobby', () => {
        const preCall = startPatient();
        preCall.client.emit({ type: 'call-ended', end: { duration: 1 } });
        preCall.client.emit({
          type: 'media-state',
          state: { audio: true, video: true },
        });
        expect(preCall.actor.getSnapshot().value).toBe('preCall');
        expect(preCall.actor.getSnapshot().context.peerMediaState).toBeNull();

        const lobby = patientInLobby();
        lobby.actor.send({ type: 'PEER_STATE', state: 'connected' });
        lobby.actor.send({
          type: 'REMOTE_STREAM',
          stream: {} as unknown as MediaStream,
        });
        lobby.client.emit({ type: 'call-ended', end: { duration: 1 } });
        expect(lobby.actor.getSnapshot().value).toBe('lobby');
        expect(lobby.actor.getSnapshot().context.remoteStream).toBeNull();
        expect(lobby.actor.getSnapshot().context.endReason).toBeNull();
      });

      it('TOGGLE_MIC and TOGGLE_CAMERA only act during the call', async () => {
        const lobby = patientInLobby();
        lobby.actor.send({ type: 'TOGGLE_MIC' });
        lobby.actor.send({ type: 'TOGGLE_CAMERA' });
        expect(lobby.media.getSnapshot().micOn).toBe(true);
        expect(lobby.media.getSnapshot().cameraOn).toBe(true);

        for (const [, start] of callStates) {
          const { actor, media } = await start();
          actor.send({ type: 'TOGGLE_MIC' });
          actor.send({ type: 'TOGGLE_CAMERA' });
          expect(media.getSnapshot().micOn).toBe(false);
          expect(media.getSnapshot().cameraOn).toBe(false);
          actor.send({ type: 'TOGGLE_MIC' });
          expect(media.getSnapshot().micOn).toBe(true);
        }
      });
    });

    describe('media:state', () => {
      it('sends the state when the call connects, and not again on a repeated connected', async () => {
        const { client, peers } = await connectedCall();
        expect(client.sent('media-state')).toEqual([
          { type: 'media-state', state: { audio: true, video: true } },
        ]);
        await client.answer('media-state', { ok: true });
        peers.latest().setState('connected');
        expect(client.sent('media-state')).toHaveLength(1);
      });

      it('does not send in connecting: the state waits for connected', async () => {
        const { client, actor, peers } = await patientConnecting();
        actor.send({ type: 'TOGGLE_CAMERA' });
        expect(client.sent('media-state')).toEqual([]);
        peers.latest().setState('connected');
        expect(client.sent('media-state')).toEqual([
          { type: 'media-state', state: { audio: true, video: false } },
        ]);
      });

      it('sends each change; one at a time, the latest after the answer', async () => {
        const { client, actor } = await connectedCall();
        actor.send({ type: 'TOGGLE_MIC' });
        actor.send({ type: 'TOGGLE_CAMERA' });
        // The first state is still unanswered: nothing else goes out.
        expect(client.sent('media-state')).toHaveLength(1);
        await client.answer('media-state', { ok: true });
        expect(client.sent('media-state')).toHaveLength(2);
        expect(client.sent('media-state').at(-1)?.state).toEqual({
          audio: false,
          video: false,
        });
      });

      it('in reconnecting, changes are still sent', async () => {
        const { client, actor } = await reconnectingCall();
        await client.answer('media-state', { ok: true });
        actor.send({ type: 'TOGGLE_MIC' });
        expect(client.sent('media-state').at(-1)?.state).toEqual({
          audio: false,
          video: true,
        });
      });

      it('after rate-limited, sends the latest state once the 1 s window passed', async () => {
        const { client, actor } = await connectedCall();
        await client.answer('media-state', { ok: true });
        actor.send({ type: 'TOGGLE_MIC' });
        await client.answer('media-state', {
          ok: false,
          error: 'rate-limited',
        });
        actor.send({ type: 'TOGGLE_CAMERA' });
        await tick(999);
        expect(client.sent('media-state')).toHaveLength(2);
        await tick(1);
        expect(client.sent('media-state')).toHaveLength(3);
        expect(client.sent('media-state').at(-1)?.state).toEqual({
          audio: false,
          video: false,
        });
      });

      it('after not-admitted, waits for the next JOINED to send the latest state', async () => {
        const { client, actor } = await connectedCall();
        await client.answer('media-state', {
          ok: false,
          error: 'not-admitted',
        });
        actor.send({ type: 'TOGGLE_MIC' });
        await tick(5_000);
        expect(client.sent('media-state')).toHaveLength(1);
        client.emit(patientJoined('admitted'));
        expect(client.sent('media-state')).toHaveLength(2);
        expect(client.sent('media-state').at(-1)?.state).toEqual({
          audio: false,
          video: true,
        });
      });

      it('a camera switch in progress sends no passing "camera off"', async () => {
        const { client, media } = await connectedCall();
        await client.answer('media-state', { ok: true });
        const camera = media.getSnapshot().videoStream;
        media.update({ requesting: true, videoStream: null });
        media.update({ requesting: false, videoStream: camera });
        expect(client.sent('media-state')).toHaveLength(1);
      });

      it('a camera that stops working is sent as off', async () => {
        const { client, media } = await connectedCall();
        await client.answer('media-state', { ok: true });
        media.update({ videoStream: null });
        expect(client.sent('media-state').at(-1)?.state).toEqual({
          audio: true,
          video: false,
        });
      });
    });
  });
});
