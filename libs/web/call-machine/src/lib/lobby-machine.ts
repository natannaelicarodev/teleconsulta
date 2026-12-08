import type {
  ConsultationJoin,
  ParticipantRole,
  PatientStatus,
} from '@teleconsulta/contracts';
import { assign, enqueueActions, fromCallback, sendTo, setup } from 'xstate';
import type {
  DecisionResult,
  JoinSuccess,
  SignalingClient,
  SignalingClientEvent,
  SignalingConnection,
  SignalingError,
} from './signaling-client.js';

/**
 * The waiting-room part of the call machine (Etapa 2). It uses only states
 * from CALL_STATES:
 *
 * - patient: preCall → lobby → connecting | denied;
 * - doctor: stays in preCall, with the waiting patient (at most one) in the
 *   context, and goes to connecting after admitting them;
 * - HANG_UP, from any state, goes to ended.
 *
 * Errors and the connection state live in the context, not in new states.
 * `connecting` has no way out but HANG_UP for now: Etapa 3 adds WebRTC and
 * the `connected` and `reconnecting` states.
 *
 * The machine owns the signaling client from its input: when the machine
 * stops (ended, denied, or the actor stopped), the client is closed.
 */

export type LobbyInput =
  | {
      role: 'doctor';
      client: SignalingClient;
      consultationId: string;
      displayName: string;
      doctorKey: string;
    }
  | {
      role: 'patient';
      client: SignalingClient;
      consultationId: string;
      /** Token from an earlier join (page reload), to keep the seat. */
      participantToken?: string;
    };

export interface LobbyPatient {
  name: string;
  status: PatientStatus;
}

export type LobbyError = SignalingError;

export interface LobbyContext {
  role: ParticipantRole;
  consultationId: string;
  client: SignalingClient;
  /** Name sent in the join: the doctor's from the input, the patient's from JOIN. */
  displayName: string | null;
  doctorKey: string | null;
  /** Patient: token to persist, so a reload keeps the seat. */
  participantToken: string | null;
  /**
   * The server confirmed the join on the current connection. False again
   * when the connection drops, until the join sent on reconnection is
   * confirmed. The UI shows "waiting for the doctor" only when true.
   */
  joined: boolean;
  /** Doctor: the patient in the waiting room or admitted, if any. */
  patient: LobbyPatient | null;
  /** Doctor: decision sent and not answered yet. */
  pendingDecision: 'admit' | 'deny' | null;
  error: LobbyError | null;
  signalingConnection: SignalingConnection;
}

export type LobbyEvent =
  // From the UI
  | { type: 'JOIN'; displayName: string }
  | { type: 'ADMIT' }
  | { type: 'DENY' }
  | { type: 'HANG_UP' }
  // From the signaling client
  | { type: 'CONNECTION_CHANGED'; connection: SignalingConnection }
  | { type: 'JOINED'; ack: JoinSuccess }
  | { type: 'JOIN_FAILED'; error: SignalingError }
  | { type: 'PATIENT_WAITING'; patientName: string }
  | { type: 'PATIENT_RETURNED'; patientName: string }
  | { type: 'ADMITTED' }
  | { type: 'DENIED' }
  | { type: 'PEER_LEFT' }
  | { type: 'INVALID_MESSAGE' }
  | {
      type: 'DECISION_DONE';
      decision: 'admit' | 'deny';
      result: DecisionResult;
    };

/** Commands the machine sends to the signaling actor. */
type SignalingCommand =
  | { type: 'join'; request: ConsultationJoin }
  | { type: 'admit' | 'deny'; consultationId: string };

function toLobbyEvent(event: SignalingClientEvent): LobbyEvent {
  switch (event.type) {
    case 'connection':
      return { type: 'CONNECTION_CHANGED', connection: event.connection };
    case 'joined':
      return { type: 'JOINED', ack: event.ack };
    case 'join-failed':
      return { type: 'JOIN_FAILED', error: event.error };
    case 'patient-waiting':
      return { type: 'PATIENT_WAITING', patientName: event.patientName };
    case 'patient-returned':
      return { type: 'PATIENT_RETURNED', patientName: event.patientName };
    case 'admitted':
      return { type: 'ADMITTED' };
    case 'denied':
      return { type: 'DENIED' };
    case 'peer-left':
      return { type: 'PEER_LEFT' };
    case 'invalid-message':
      return { type: 'INVALID_MESSAGE' };
  }
}

/**
 * Bridge between the machine and the signaling client: turns the client's
 * events into machine events and runs the machine's commands. Stopping it
 * closes the client.
 */
const signalingBridge = fromCallback<
  SignalingCommand,
  { client: SignalingClient },
  LobbyEvent
>(({ input, sendBack, receive }) => {
  const { client } = input;
  let running = true;
  const unsubscribe = client.on((event) => sendBack(toLobbyEvent(event)));
  receive((command) => {
    if (command.type === 'join') {
      client.join(command.request);
      return;
    }
    const decision = command.type;
    void client[decision](command.consultationId).then((result) => {
      if (running) {
        sendBack({ type: 'DECISION_DONE', decision, result });
      }
    });
  });
  return () => {
    running = false;
    unsubscribe();
    client.close();
  };
});

export const lobbyMachine = setup({
  types: {
    context: {} as LobbyContext,
    events: {} as LobbyEvent,
    input: {} as LobbyInput,
  },
  actors: { signalingBridge },
  guards: {
    isDoctor: ({ context }) => context.role === 'doctor',
    isPatient: ({ context }) => context.role === 'patient',
    canDecide: ({ context }) =>
      context.role === 'doctor' &&
      context.patient?.status === 'waiting' &&
      context.pendingDecision === null,
  },
  actions: {
    sendJoin: sendTo('signaling', ({ context }): SignalingCommand => {
      const request: ConsultationJoin =
        context.role === 'doctor'
          ? {
              consultationId: context.consultationId,
              role: 'doctor',
              displayName: context.displayName ?? '',
              doctorKey: context.doctorKey ?? '',
            }
          : {
              consultationId: context.consultationId,
              role: 'patient',
              displayName: context.displayName ?? '',
              ...(context.participantToken === null
                ? {}
                : { participantToken: context.participantToken }),
            };
      return { type: 'join', request };
    }),
    assignJoined: assign(({ event }) => {
      if (event.type !== 'JOINED') {
        return {};
      }
      const { ack } = event;
      return ack.role === 'patient'
        ? { participantToken: ack.participantToken, joined: true, error: null }
        : {
            joined: true,
            patient: ack.patient,
            // A reconnection answers again: an unanswered decision is lost.
            pendingDecision: null,
          };
    }),
    assignJoinError: assign({
      joined: false,
      error: ({ event }) => (event.type === 'JOIN_FAILED' ? event.error : null),
    }),
  },
}).createMachine({
  id: 'lobby',
  context: ({ input }) => ({
    role: input.role,
    consultationId: input.consultationId,
    client: input.client,
    displayName: input.role === 'doctor' ? input.displayName : null,
    doctorKey: input.role === 'doctor' ? input.doctorKey : null,
    participantToken:
      input.role === 'patient' ? (input.participantToken ?? null) : null,
    patient: null,
    pendingDecision: null,
    error: null,
    joined: false,
    signalingConnection: input.client.getConnection(),
  }),
  invoke: {
    id: 'signaling',
    src: 'signalingBridge',
    input: ({ context }) => ({ client: context.client }),
  },
  on: {
    HANG_UP: '.ended',
    CONNECTION_CHANGED: {
      actions: assign({
        signalingConnection: ({ event }) => event.connection,
        joined: ({ context, event }) =>
          event.connection === 'connected' ? context.joined : false,
      }),
    },
    JOINED: { actions: 'assignJoined' },
    JOIN_FAILED: { actions: 'assignJoinError' },
    INVALID_MESSAGE: { actions: assign({ error: 'invalid-response' }) },
    PATIENT_WAITING: {
      guard: 'isDoctor',
      actions: assign({
        patient: ({ event }) => ({
          name: event.patientName,
          status: 'waiting',
        }),
        pendingDecision: null,
      }),
    },
    PATIENT_RETURNED: {
      guard: 'isDoctor',
      actions: assign({
        patient: ({ event }) => ({
          name: event.patientName,
          status: 'admitted',
        }),
      }),
    },
    PEER_LEFT: {
      guard: 'isDoctor',
      actions: assign({ patient: null, pendingDecision: null }),
    },
  },
  initial: 'preCall',
  states: {
    preCall: {
      // The doctor joins right away, to see the waiting room from preCall.
      entry: enqueueActions(({ context, enqueue }) => {
        if (context.role === 'doctor') {
          enqueue('sendJoin');
        }
      }),
      on: {
        JOIN: {
          guard: 'isPatient',
          target: 'lobby',
          actions: assign({
            displayName: ({ event }) => event.displayName,
            error: null,
          }),
        },
        JOINED: [
          {
            // The doctor reloaded the page after admitting the patient.
            guard: ({ context, event }) =>
              context.role === 'doctor' &&
              event.ack.role === 'doctor' &&
              event.ack.patient?.status === 'admitted',
            target: 'connecting',
            actions: 'assignJoined',
          },
          { actions: 'assignJoined' },
        ],
        ADMIT: {
          guard: 'canDecide',
          actions: [
            assign({ pendingDecision: 'admit', error: null }),
            sendTo('signaling', ({ context }): SignalingCommand => ({
              type: 'admit',
              consultationId: context.consultationId,
            })),
          ],
        },
        DENY: {
          guard: 'canDecide',
          actions: [
            assign({ pendingDecision: 'deny', error: null }),
            sendTo('signaling', ({ context }): SignalingCommand => ({
              type: 'deny',
              consultationId: context.consultationId,
            })),
          ],
        },
        DECISION_DONE: [
          {
            guard: ({ context, event }) =>
              event.decision === context.pendingDecision && !event.result.ok,
            actions: assign({
              pendingDecision: null,
              error: ({ event }) =>
                event.result.ok ? null : event.result.error,
            }),
          },
          {
            guard: ({ context, event }) =>
              event.decision === context.pendingDecision &&
              event.decision === 'admit',
            target: 'connecting',
            actions: assign({
              pendingDecision: null,
              patient: ({ context }) =>
                context.patient && { ...context.patient, status: 'admitted' },
            }),
          },
          {
            guard: ({ context, event }) =>
              event.decision === context.pendingDecision &&
              event.decision === 'deny',
            actions: assign({ pendingDecision: null, patient: null }),
          },
        ],
      },
    },
    lobby: {
      entry: 'sendJoin',
      on: {
        JOINED: [
          {
            // The patient came back after being admitted.
            guard: ({ event }) =>
              event.ack.role === 'patient' && event.ack.status === 'admitted',
            target: 'connecting',
            actions: 'assignJoined',
          },
          { actions: 'assignJoined' },
        ],
        JOIN_FAILED: { target: 'preCall', actions: 'assignJoinError' },
        ADMITTED: { target: 'connecting' },
        DENIED: { target: 'denied' },
      },
    },
    connecting: {},
    denied: { type: 'final' },
    ended: { type: 'final' },
  },
});
