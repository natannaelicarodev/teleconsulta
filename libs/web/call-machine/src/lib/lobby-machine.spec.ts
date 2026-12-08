import type { ConsultationJoin } from '@teleconsulta/contracts';
import { createActor } from 'xstate';
import { CALL_STATES } from './call-states.js';
import { lobbyMachine, type LobbyInput } from './lobby-machine.js';
import type {
  DecisionResult,
  SignalingClient,
  SignalingClientEvent,
  SignalingClientListener,
  SignalingConnection,
} from './signaling-client.js';

const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const DOCTOR_KEY = 'd'.repeat(43);
const TOKEN = 't'.repeat(43);

interface Deferred {
  resolve(result: DecisionResult): void;
}

/** Signaling client double: the test plays the server. */
class FakeClient implements SignalingClient {
  readonly joins: ConsultationJoin[] = [];
  readonly decisions: Array<{
    type: 'admit' | 'deny';
    consultationId: string;
  }> = [];
  private readonly pending: Deferred[] = [];
  private readonly listeners = new Set<SignalingClientListener>();
  closeCalls = 0;

  join(request: ConsultationJoin): void {
    this.joins.push(request);
  }

  admit(consultationId: string): Promise<DecisionResult> {
    return this.decide('admit', consultationId);
  }

  deny(consultationId: string): Promise<DecisionResult> {
    return this.decide('deny', consultationId);
  }

  getConnection(): SignalingConnection {
    return 'idle';
  }

  on(listener: SignalingClientListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.closeCalls += 1;
  }

  emit(event: SignalingClientEvent): void {
    for (const listener of [...this.listeners]) {
      listener(event);
    }
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  /** Answers the oldest decision still waiting. */
  async answer(result: DecisionResult): Promise<void> {
    const next = this.pending.shift();
    if (!next) {
      throw new Error('no decision is waiting');
    }
    next.resolve(result);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  private decide(
    type: 'admit' | 'deny',
    consultationId: string,
  ): Promise<DecisionResult> {
    this.decisions.push({ type, consultationId });
    return new Promise((resolve) => this.pending.push({ resolve }));
  }
}

function startPatient(participantToken?: string) {
  const client = new FakeClient();
  const input: LobbyInput = {
    role: 'patient',
    client,
    consultationId: CONSULTATION_ID,
    ...(participantToken ? { participantToken } : {}),
  };
  const actor = createActor(lobbyMachine, { input });
  actor.start();
  return { client, actor };
}

function startDoctor() {
  const client = new FakeClient();
  const actor = createActor(lobbyMachine, {
    input: {
      role: 'doctor',
      client,
      consultationId: CONSULTATION_ID,
      displayName: 'Dra. Exemplo',
      doctorKey: DOCTOR_KEY,
    },
  });
  actor.start();
  return { client, actor };
}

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

describe('lobbyMachine', () => {
  it('uses only states from CALL_STATES', () => {
    const states = Object.keys(lobbyMachine.root.states);
    expect(states).toEqual([
      'preCall',
      'lobby',
      'connecting',
      'denied',
      'ended',
    ]);
    for (const state of states) {
      expect(CALL_STATES).toContain(state);
    }
    for (const state of Object.values(lobbyMachine.root.states)) {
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
      expect(client.decisions).toEqual([]);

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
      expect(client.decisions).toEqual([
        { type: 'admit', consultationId: CONSULTATION_ID },
      ]);
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(actor.getSnapshot().context.pendingDecision).toBe('admit');

      await client.answer({ ok: true });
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
      await client.answer({ ok: false, error: 'not-admitted' });
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(actor.getSnapshot().context.error).toBe('not-admitted');
      expect(actor.getSnapshot().context.pendingDecision).toBeNull();
    });

    it('DENY removes the patient after the server accepts it', async () => {
      const { client, actor } = doctorWithWaitingPatient();
      actor.send({ type: 'DENY' });
      expect(client.decisions).toEqual([
        { type: 'deny', consultationId: CONSULTATION_ID },
      ]);
      await client.answer({ ok: true });
      expect(actor.getSnapshot().value).toBe('preCall');
      expect(actor.getSnapshot().context.patient).toBeNull();
    });

    it('ignores ADMIT and DENY without a waiting patient or with a decision pending', () => {
      const { client, actor } = startDoctor();
      actor.send({ type: 'ADMIT' });
      actor.send({ type: 'DENY' });
      expect(client.decisions).toEqual([]);

      client.emit({ type: 'patient-waiting', patientName: 'Maria Exemplo' });
      actor.send({ type: 'ADMIT' });
      actor.send({ type: 'ADMIT' });
      actor.send({ type: 'DENY' });
      expect(client.decisions).toHaveLength(1);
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

    it('marks the patient admitted again when they return during connecting', async () => {
      const { client, actor } = doctorWithWaitingPatient();
      actor.send({ type: 'ADMIT' });
      await client.answer({ ok: true });
      client.emit({ type: 'peer-left', reason: 'disconnected' });
      expect(actor.getSnapshot().context.patient).toBeNull();
      client.emit({ type: 'patient-returned', patientName: 'Maria Exemplo' });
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
    const inConnecting = () => {
      const started = patientInLobby();
      started.client.emit({ type: 'admitted' });
      return started;
    };
    const doctorInPreCall = () => startDoctor();

    it.each([
      ['preCall', inPreCall],
      ['lobby', inLobby],
      ['connecting', inConnecting],
      ['preCall (doctor)', doctorInPreCall],
    ])('%s → ended, closing the client', (_, start) => {
      const { client, actor } = start();
      actor.send({ type: 'HANG_UP' });
      expect(actor.getSnapshot().value).toBe('ended');
      expect(actor.getSnapshot().status).toBe('done');
      expect(client.closeCalls).toBe(1);
      expect(client.listenerCount()).toBe(0);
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
      await client.answer({ ok: true });
      expect(actor.getSnapshot().value).toBe('ended');
    });
  });

  it('stopping the actor closes the client', () => {
    const { client, actor } = doctorWithWaitingPatient();
    actor.stop();
    expect(client.closeCalls).toBe(1);
    expect(client.listenerCount()).toBe(0);
  });
});
