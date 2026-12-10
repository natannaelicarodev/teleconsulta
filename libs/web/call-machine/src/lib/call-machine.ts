import type {
  CallEndReason,
  ConsultationJoin,
  MediaState,
  ParticipantRole,
  PatientStatus,
} from '@teleconsulta/contracts';
import type { LocalMedia } from '@teleconsulta/media';
import type { PeerSignal } from '@teleconsulta/webrtc';
import {
  assign,
  enqueueActions,
  fromCallback,
  sendTo,
  setup,
  spawnChild,
  type EventObject,
} from 'xstate';
import type { IceServersFallbackReason } from './ice-servers.js';
import { mediaStateOf, sameMediaState } from './media-state.js';
import {
  peerActor,
  type CallPeerErrorKind,
  type PeerActorEvent,
  type PeerCommand,
  type PeerSessionFactory,
} from './peer-actor.js';
import type {
  DecisionResult,
  JoinSuccess,
  RequestResult,
  SignalingClient,
  SignalingClientEvent,
  SignalingConnection,
  SignalingError,
} from './signaling-client.js';

/**
 * The call machine. It uses only states from CALL_STATES:
 *
 * - patient: preCall → lobby → connecting | denied;
 * - doctor: stays in preCall, with the waiting patient (at most one) in the
 *   context, and goes to connecting after admitting them;
 * - connecting → connected ⇄ reconnecting → ended, driven only by the
 *   RTCPeerConnection's connectionState and two 30 s deadlines;
 * - HANG_UP, from any state, goes to ended.
 *
 * Errors and the connection state live in the context, not in new states.
 *
 * The machine owns the signaling client from its input: when it stops
 * (ended, denied, or the actor stopped), the client is closed. It does not
 * own the local media: the page stops the tracks.
 */

/** No connection after this long in connecting: the call did not happen. */
export const CONNECT_TIMEOUT_MS = 30_000;

/** No connection back after this long in reconnecting: the call is lost. */
export const RECONNECT_TIMEOUT_MS = 30_000;

/** After `rate-limited`, the server's 1 s window has passed. */
export const MEDIA_STATE_RETRY_MS = 1_000;

/**
 * How long a stopping machine waits for the call:end acknowledgement
 * before closing the signaling client. Closing at once would drop the
 * message when the signaling connection is slow or dropping.
 */
export const END_CALL_CLOSE_TIMEOUT_MS = 2_000;

interface CallDependencies {
  /** Signaling server, for GET /ice-servers. */
  baseUrl: string;
  /** The page's camera and microphone. The machine never stops them. */
  localMedia: LocalMedia;
  /** 'relay' forces TURN (manual test with ?ice=relay). */
  iceTransportPolicy?: RTCIceTransportPolicy;
  /** Tests only: the real one comes from libs/web/webrtc. */
  createPeerSession?: PeerSessionFactory;
  /** Tests only: defaults to the global fetch. */
  fetch?: typeof fetch;
}

export type CallInput = CallDependencies &
  (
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
      }
  );

export interface CallPatient {
  name: string;
  status: PatientStatus;
}

export type CallError = SignalingError;

/**
 * Why the call ended. The UI turns it into text.
 *
 * - `local-hang-up`: this side hung up.
 * - `remote-hang-up`: the other side hung up.
 * - `connection-lost`: the connection dropped and did not come back.
 * - `connect-failed`: the call never connected.
 */
export type CallEndCode =
  'local-hang-up' | 'remote-hang-up' | 'connection-lost' | 'connect-failed';

interface MediaStateOut {
  /** Last state the server accepted. */
  sent: MediaState | null;
  /** Sent and not answered yet: one at a time. */
  inFlight: MediaState | null;
  /** Waiting for the rate limit window after `rate-limited`. */
  retryScheduled: boolean;
  /**
   * The last send failed for another reason (not-admitted, timeout,
   * disconnected): wait for the next JOINED instead of trying again at
   * once, which would loop.
   */
  waitingRejoin: boolean;
}

export interface CallContext {
  role: ParticipantRole;
  consultationId: string;
  client: SignalingClient;
  deps: CallDependencies;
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
  patient: CallPatient | null;
  /** Doctor: decision sent and not answered yet. */
  pendingDecision: 'admit' | 'deny' | null;
  error: CallError | null;
  signalingConnection: SignalingConnection;
  /** When the call first connected (ms since epoch); the duration counts from it. */
  connectedAt: number | null;
  endReason: CallEndCode | null;
  /** The other side's audio and video: one stream for the whole call. */
  remoteStream: MediaStream | null;
  /** The other side's microphone and camera, from media:state. */
  peerMediaState: MediaState | null;
  /**
   * The other side's signaling connection. Only the signaling: the media
   * can still flow while it is false.
   */
  peerSignalingConnected: boolean;
  /** Last failure inside the peer session. Does not change the state. */
  peerError: CallPeerErrorKind | null;
  /** Why the TURN credential was not used, if it was not. */
  iceFallbackReason: IceServersFallbackReason | null;
  /** This side's microphone and camera, as sent with media:state. */
  localMediaState: MediaState;
  mediaStateOut: MediaStateOut;
}

export type CallEvent =
  // From the UI
  | { type: 'JOIN'; displayName: string }
  | { type: 'ADMIT' }
  | { type: 'DENY' }
  | { type: 'HANG_UP' }
  | { type: 'TOGGLE_MIC' }
  | { type: 'TOGGLE_CAMERA' }
  // From the signaling client
  | { type: 'CONNECTION_CHANGED'; connection: SignalingConnection }
  | { type: 'JOINED'; ack: JoinSuccess }
  | { type: 'JOIN_FAILED'; error: SignalingError }
  | { type: 'PATIENT_WAITING'; patientName: string }
  | { type: 'PATIENT_RETURNED'; patientName: string }
  | { type: 'ADMITTED' }
  | { type: 'DENIED' }
  | { type: 'PEER_LEFT' }
  | { type: 'SIGNAL'; signal: PeerSignal }
  | { type: 'CALL_ENDED'; reason: CallEndReason | undefined }
  | { type: 'PEER_MEDIA_STATE'; state: MediaState }
  | { type: 'INVALID_MESSAGE' }
  | {
      type: 'DECISION_DONE';
      decision: 'admit' | 'deny';
      result: DecisionResult;
    }
  | { type: 'MEDIA_STATE_SENT'; state: MediaState; result: RequestResult }
  // From the peer actor and the local media
  | PeerActorEvent
  | { type: 'LOCAL_MEDIA'; state: MediaState }
  // Internal
  | { type: 'MEDIA_STATE_RETRY' };

/** Commands the machine sends to the signaling actor. */
type SignalingCommand =
  | { type: 'join'; request: ConsultationJoin }
  | { type: 'admit' | 'deny'; consultationId: string }
  | { type: 'media-state'; state: MediaState }
  | { type: 'end-call'; duration: number; reason: CallEndReason };

function toCallEvent(event: SignalingClientEvent): CallEvent {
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
    case 'signal-description':
      return {
        type: 'SIGNAL',
        signal: { kind: 'description', description: event.description },
      };
    case 'signal-candidate':
      return {
        type: 'SIGNAL',
        signal: { kind: 'candidate', candidate: event.candidate },
      };
    case 'call-ended':
      return { type: 'CALL_ENDED', reason: event.end.reason };
    case 'media-state':
      return { type: 'PEER_MEDIA_STATE', state: event.state };
    case 'invalid-message':
      return { type: 'INVALID_MESSAGE' };
  }
}

/**
 * Bridge between the machine and the signaling client: turns the client's
 * events into machine events and runs the machine's commands. Stopping it
 * closes the client, after the call:end in flight (if any) is answered or
 * END_CALL_CLOSE_TIMEOUT_MS passed.
 */
const signalingBridge = fromCallback<
  SignalingCommand,
  { client: SignalingClient },
  CallEvent
>(({ input, sendBack, receive }) => {
  const { client } = input;
  let running = true;
  let ending: Promise<RequestResult> | null = null;
  const unsubscribe = client.on((event) => sendBack(toCallEvent(event)));
  receive((command) => {
    switch (command.type) {
      case 'join':
        client.join(command.request);
        return;
      case 'media-state': {
        const { state } = command;
        void client.sendMediaState(state).then((result) => {
          if (running) {
            sendBack({ type: 'MEDIA_STATE_SENT', state, result });
          }
        });
        return;
      }
      case 'end-call':
        ending = client.endCall(command.duration, command.reason);
        return;
      case 'admit':
      case 'deny': {
        const decision = command.type;
        void client[decision](command.consultationId).then((result) => {
          if (running) {
            sendBack({ type: 'DECISION_DONE', decision, result });
          }
        });
        return;
      }
    }
  });
  return () => {
    running = false;
    unsubscribe();
    const pending = ending;
    if (pending === null) {
      client.close();
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, END_CALL_CLOSE_TIMEOUT_MS);
    });
    void Promise.race([pending, limit]).then(() => {
      clearTimeout(timer);
      client.close();
    });
  };
});

/** Tells the machine when the media state to send changes. */
const localMediaWatcher = fromCallback<
  EventObject,
  { localMedia: LocalMedia; initial: MediaState },
  CallEvent
>(({ input, sendBack }) => {
  const { localMedia } = input;
  let last = input.initial;
  return localMedia.subscribe(() => {
    const next = mediaStateOf(localMedia.getSnapshot(), last);
    if (!sameMediaState(next, last)) {
      last = next;
      sendBack({ type: 'LOCAL_MEDIA', state: next });
    }
  });
});

function durationOf(context: CallContext): number {
  return context.connectedAt === null
    ? 0
    : Math.max(0, Math.floor((Date.now() - context.connectedAt) / 1_000));
}

function remoteEndCode(reason: CallEndReason | undefined): CallEndCode {
  switch (reason) {
    case 'connection-lost':
      return 'connection-lost';
    case 'connect-failed':
      return 'connect-failed';
    case 'hang-up':
    case undefined:
      return 'remote-hang-up';
  }
}

const machineSetup = setup({
  types: {
    context: {} as CallContext,
    events: {} as CallEvent,
    input: {} as CallInput,
  },
  actors: { signalingBridge, localMediaWatcher, peerActor },
  guards: {
    isDoctor: ({ context }) => context.role === 'doctor',
    isPatient: ({ context }) => context.role === 'patient',
    canDecide: ({ context }) =>
      context.role === 'doctor' &&
      context.patient?.status === 'waiting' &&
      context.pendingDecision === null,
    joinedAdmitted: ({ event }) =>
      event.type === 'JOINED' &&
      (event.ack.role === 'patient'
        ? event.ack.status === 'admitted'
        : event.ack.patient?.status === 'admitted'),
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
    spawnPeer: spawnChild('peerActor', {
      id: 'peer',
      input: ({ context }) => ({
        polite: context.role === 'patient',
        baseUrl: context.deps.baseUrl,
        consultationId: context.consultationId,
        credential:
          (context.role === 'doctor'
            ? context.doctorKey
            : context.participantToken) ?? '',
        localMedia: context.deps.localMedia,
        client: context.client,
        ...(context.deps.iceTransportPolicy
          ? { iceTransportPolicy: context.deps.iceTransportPolicy }
          : {}),
        ...(context.deps.createPeerSession
          ? { createPeerSession: context.deps.createPeerSession }
          : {}),
        ...(context.deps.fetch ? { fetch: context.deps.fetch } : {}),
      }),
    }),
    forwardSignal: sendTo('peer', ({ event }): PeerCommand => {
      if (event.type !== 'SIGNAL') {
        throw new Error(`forwardSignal got ${event.type}`);
      }
      return { type: 'signal', signal: event.signal };
    }),
    /**
     * call:end, best effort: the machine does not wait for the ack. Only
     * on the transitions this side causes: never after call:ended, and
     * never when the actor is stopped (a reload keeps the 60 s seat,
     * ADR 0009).
     */
    sendEndCall: sendTo(
      'signaling',
      ({ context }, params: { reason: CallEndReason }): SignalingCommand => ({
        type: 'end-call',
        duration: durationOf(context),
        reason: params.reason,
      }),
    ),
    assignLocalMedia: assign({
      localMediaState: ({ context, event }) =>
        event.type === 'LOCAL_MEDIA' ? event.state : context.localMediaState,
    }),
    /**
     * Sends the current media state if the server does not have it yet:
     * one message at a time, none while waiting for the rate limit window.
     */
    flushMediaState: enqueueActions(({ context, enqueue }) => {
      const out = context.mediaStateOut;
      const state = context.localMediaState;
      if (
        out.inFlight !== null ||
        out.retryScheduled ||
        out.waitingRejoin ||
        sameMediaState(state, out.sent)
      ) {
        return;
      }
      enqueue.assign({ mediaStateOut: { ...out, inFlight: state } });
      enqueue.sendTo('signaling', {
        type: 'media-state',
        state,
      } satisfies SignalingCommand);
    }),
    /** Answer to media:state. No failure is an error of the call. */
    settleMediaState: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== 'MEDIA_STATE_SENT') {
        return;
      }
      const out = context.mediaStateOut;
      const { result } = event;
      if (result.ok) {
        enqueue.assign({
          mediaStateOut: { ...out, inFlight: null, sent: event.state },
        });
        return;
      }
      if (result.error === 'rate-limited') {
        enqueue.assign({
          mediaStateOut: { ...out, inFlight: null, retryScheduled: true },
        });
        enqueue.raise(
          { type: 'MEDIA_STATE_RETRY' },
          { delay: MEDIA_STATE_RETRY_MS, id: 'media-state-retry' },
        );
        return;
      }
      // not-admitted (this side dropped), timeout, disconnected: sent again
      // on the next JOINED.
      enqueue.assign({
        mediaStateOut: { ...out, inFlight: null, waitingRejoin: true },
      });
    }),
    endRejoinWait: assign({
      mediaStateOut: ({ context }) => ({
        ...context.mediaStateOut,
        waitingRejoin: false,
      }),
    }),
    endRetryWait: assign({
      mediaStateOut: ({ context }) => ({
        ...context.mediaStateOut,
        retryScheduled: false,
      }),
    }),
    markLocalHangUp: assign({ endReason: 'local-hang-up' }),
    assignRemoteEnd: assign({
      endReason: ({ event }) =>
        remoteEndCode(event.type === 'CALL_ENDED' ? event.reason : undefined),
    }),
    setPeerSignaling: assign((_, params: { connected: boolean }) => ({
      peerSignalingConnected: params.connected,
    })),
    assignPatientReturned: assign(({ context, event }) =>
      event.type === 'PATIENT_RETURNED'
        ? {
            patient: { name: event.patientName, status: 'admitted' as const },
            peerSignalingConnected: true,
          }
        : { patient: context.patient },
    ),
    assignPeerMediaState: assign({
      // A new object with only the two fields, like the server sends.
      peerMediaState: ({ context, event }) =>
        event.type === 'PEER_MEDIA_STATE'
          ? { audio: event.state.audio, video: event.state.video }
          : context.peerMediaState,
    }),
    assignRemoteStream: assign({
      remoteStream: ({ context, event }) =>
        event.type === 'REMOTE_STREAM' ? event.stream : context.remoteStream,
    }),
    assignPeerError: assign({
      peerError: ({ context, event }) =>
        event.type === 'PEER_ERROR' ? event.kind : context.peerError,
    }),
    assignIceFallback: assign({
      iceFallbackReason: ({ context, event }) =>
        event.type === 'ICE_FALLBACK'
          ? event.reason
          : context.iceFallbackReason,
    }),
    toggleMic: ({ context }) => {
      const media = context.deps.localMedia;
      media.setMicOn(!media.getSnapshot().micOn);
    },
    toggleCamera: ({ context }) => {
      const media = context.deps.localMedia;
      media.setCameraOn(!media.getSnapshot().cameraOn);
    },
  },
});

/**
 * Events handled the same way in connecting, connected and reconnecting.
 * The state-specific ones (connectionState, deadlines, media:state) are in
 * each state.
 */
const inCall = {
  HANG_UP: {
    target: 'ended',
    actions: [
      'markLocalHangUp',
      { type: 'sendEndCall', params: { reason: 'hang-up' } },
    ],
  },
  CALL_ENDED: { target: 'ended', actions: 'assignRemoteEnd' },
  SIGNAL: {
    actions: [
      { type: 'setPeerSignaling', params: { connected: true } },
      'forwardSignal',
    ],
  },
  // The other side's signaling dropped; the media may still flow. The
  // doctor keeps the patient: they are still in the call.
  PEER_LEFT: {
    actions: { type: 'setPeerSignaling', params: { connected: false } },
  },
  // No new session: the old one still works (D2, plano-etapa-3).
  PATIENT_RETURNED: { guard: 'isDoctor', actions: 'assignPatientReturned' },
  PATIENT_WAITING: { actions: [] },
  PEER_MEDIA_STATE: { actions: 'assignPeerMediaState' },
  REMOTE_STREAM: { actions: 'assignRemoteStream' },
  PEER_ERROR: { actions: 'assignPeerError' },
  ICE_FALLBACK: { actions: 'assignIceFallback' },
  TOGGLE_MIC: { actions: 'toggleMic' },
  TOGGLE_CAMERA: { actions: 'toggleCamera' },
} as const;

/** In connected and reconnecting, the media state goes to the server. */
const sendsMediaState = {
  JOINED: {
    // A rejoin during the call (the Socket.IO dropped, the media went on)
    // does not go back to connecting. A state that failed with
    // not-admitted is sent again.
    actions: ['assignJoined', 'endRejoinWait', 'flushMediaState'],
  },
  LOCAL_MEDIA: { actions: ['assignLocalMedia', 'flushMediaState'] },
  MEDIA_STATE_SENT: { actions: ['settleMediaState', 'flushMediaState'] },
  MEDIA_STATE_RETRY: { actions: ['endRetryWait', 'flushMediaState'] },
} as const;

export const callMachine = machineSetup.createMachine({
  id: 'call',
  context: ({ input }) => {
    const { localMedia } = input;
    return {
      role: input.role,
      consultationId: input.consultationId,
      client: input.client,
      deps: {
        baseUrl: input.baseUrl,
        localMedia,
        ...(input.iceTransportPolicy
          ? { iceTransportPolicy: input.iceTransportPolicy }
          : {}),
        ...(input.createPeerSession
          ? { createPeerSession: input.createPeerSession }
          : {}),
        ...(input.fetch ? { fetch: input.fetch } : {}),
      },
      displayName: input.role === 'doctor' ? input.displayName : null,
      doctorKey: input.role === 'doctor' ? input.doctorKey : null,
      participantToken:
        input.role === 'patient' ? (input.participantToken ?? null) : null,
      patient: null,
      pendingDecision: null,
      error: null,
      joined: false,
      signalingConnection: input.client.getConnection(),
      connectedAt: null,
      endReason: null,
      remoteStream: null,
      peerMediaState: null,
      peerSignalingConnected: true,
      peerError: null,
      iceFallbackReason: null,
      localMediaState: mediaStateOf(localMedia.getSnapshot(), null),
      mediaStateOut: {
        sent: null,
        inFlight: null,
        retryScheduled: false,
        waitingRejoin: false,
      },
    };
  },
  invoke: [
    {
      id: 'signaling',
      src: 'signalingBridge',
      input: ({ context }) => ({ client: context.client }),
    },
    {
      id: 'localMedia',
      src: 'localMediaWatcher',
      input: ({ context }) => ({
        localMedia: context.deps.localMedia,
        initial: context.localMediaState,
      }),
    },
  ],
  on: {
    HANG_UP: {
      target: '.ended',
      actions: assign({ endReason: 'local-hang-up' }),
    },
    CONNECTION_CHANGED: {
      actions: assign({
        signalingConnection: ({ event }) => event.connection,
        joined: ({ context, event }) =>
          event.connection === 'connected' ? context.joined : false,
      }),
    },
    JOINED: { actions: ['assignJoined', 'endRejoinWait'] },
    JOIN_FAILED: { actions: 'assignJoinError' },
    INVALID_MESSAGE: { actions: assign({ error: 'invalid-response' }) },
    LOCAL_MEDIA: { actions: 'assignLocalMedia' },
    MEDIA_STATE_SENT: { actions: 'settleMediaState' },
    MEDIA_STATE_RETRY: { actions: 'endRetryWait' },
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
    connecting: {
      // Entered once per call: no transition comes back here, so the
      // session is created once.
      entry: 'spawnPeer',
      after: {
        [CONNECT_TIMEOUT_MS]: {
          target: 'ended',
          actions: [
            assign({ endReason: 'connect-failed' }),
            { type: 'sendEndCall', params: { reason: 'connect-failed' } },
          ],
        },
      },
      on: {
        ...inCall,
        PEER_STATE: [
          {
            guard: ({ event }) => event.state === 'connected',
            target: 'connected',
            actions: assign({ connectedAt: () => Date.now() }),
          },
          {
            guard: ({ event }) => event.state === 'failed',
            target: 'ended',
            actions: [
              assign({ endReason: 'connect-failed' }),
              { type: 'sendEndCall', params: { reason: 'connect-failed' } },
            ],
          },
        ],
        PEER_FATAL: {
          target: 'ended',
          actions: [
            assign({
              endReason: 'connect-failed',
              peerError: ({ event }) => event.kind,
            }),
            { type: 'sendEndCall', params: { reason: 'connect-failed' } },
          ],
        },
      },
    },
    connected: {
      entry: 'flushMediaState',
      on: {
        ...inCall,
        ...sendsMediaState,
        PEER_STATE: {
          guard: ({ event }) =>
            event.state === 'disconnected' || event.state === 'failed',
          target: 'reconnecting',
        },
      },
    },
    reconnecting: {
      // No reenter anywhere: the deadline counts from the first drop, even
      // if the connection goes from disconnected to failed meanwhile.
      after: {
        [RECONNECT_TIMEOUT_MS]: {
          target: 'ended',
          actions: [
            assign({ endReason: 'connection-lost' }),
            { type: 'sendEndCall', params: { reason: 'connection-lost' } },
          ],
        },
      },
      on: {
        ...inCall,
        ...sendsMediaState,
        PEER_STATE: {
          // The browser recovered by itself (ICE restart is Etapa 4).
          guard: ({ event }) => event.state === 'connected',
          target: 'connected',
        },
      },
    },
    denied: { type: 'final' },
    ended: { type: 'final' },
  },
});
