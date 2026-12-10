import {
  AckSchema,
  CallEndSchema,
  ConsultationJoinSchema,
  EmptyPayloadSchema,
  IceCandidateSchema,
  JoinAckSchema,
  MediaStateSchema,
  PatientReturnedSchema,
  PatientWaitingSchema,
  PeerLeftSchema,
  SessionDescriptionSchema,
  type AckError,
  type CallEnd,
  type CallEndReason,
  type ClientEventName,
  type ClientToServerEvents,
  type ConsultationJoin,
  type IceCandidate,
  type JoinAck,
  type MediaState,
  type PeerLeft,
  type ServerEventName,
  type ServerToClientEvents,
  type SessionDescription,
} from '@teleconsulta/contracts';
import { io, type Socket } from 'socket.io-client';

/** How long the client waits for the server to acknowledge an event. */
export const ACK_TIMEOUT_MS = 10_000;

/**
 * State of the connection to the signaling server, for the UI.
 *
 * - `idle`: no connection wanted: nothing was asked yet, or the client
 *   closed the connection after a join without a valid answer.
 * - `connecting`: first connection in progress.
 * - `connected`: connected; the join is sent (again) on every connection.
 * - `reconnecting`: the connection dropped and Socket.IO is retrying.
 * - `disconnected`: the server closed the connection (patient denied, or
 *   the same participant opened another tab) and there is no retry.
 */
export type SignalingConnection =
  'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

/**
 * Why a request failed: the server's refusal (`AckError`), or a problem on
 * the way.
 *
 * - `timeout`: no acknowledgement within ACK_TIMEOUT_MS.
 * - `disconnected`: there was no connection to send the request.
 * - `invalid-response`: the server answered something the contracts do not
 *   allow.
 */
export type SignalingError =
  AckError | 'timeout' | 'disconnected' | 'invalid-response';

export type DecisionResult =
  { ok: true } | { ok: false; error: SignalingError };

/** Result of any request answered with a plain ack. */
export type RequestResult = DecisionResult;

/** Successful join, as the server acknowledged it. */
export type JoinSuccess = Extract<JoinAck, { ok: true }>;

/** What the client tells its subscribers, already validated. */
export type SignalingClientEvent =
  | { type: 'connection'; connection: SignalingConnection }
  | { type: 'joined'; ack: JoinSuccess }
  | { type: 'join-failed'; error: SignalingError }
  | { type: 'patient-waiting'; patientName: string }
  | { type: 'patient-returned'; patientName: string }
  | { type: 'admitted' }
  | { type: 'denied' }
  | { type: 'peer-left'; reason: PeerLeft['reason'] }
  | { type: 'signal-description'; description: SessionDescription }
  | { type: 'signal-candidate'; candidate: IceCandidate }
  | { type: 'call-ended'; end: CallEnd }
  | { type: 'media-state'; state: MediaState }
  | { type: 'invalid-message'; event: ServerEventName };

export type SignalingClientListener = (event: SignalingClientEvent) => void;

export interface SignalingClient {
  /**
   * Joins the consultation. Connects if needed, and sends the join again on
   * every reconnection, with the participant token the server gave the
   * patient, so they keep their seat. A refused join is not sent again.
   */
  join(request: ConsultationJoin): void;
  /** Doctor: admits the waiting patient. */
  admit(consultationId: string): Promise<DecisionResult>;
  /** Doctor: denies the waiting patient. */
  deny(consultationId: string): Promise<DecisionResult>;
  /** Relays an offer or an answer to the other participant. */
  sendDescription(description: SessionDescription): Promise<RequestResult>;
  /** Relays an ICE candidate to the other participant. */
  sendCandidate(candidate: IceCandidate): Promise<RequestResult>;
  /** Tells the other participant whether the microphone and camera are on. */
  sendMediaState(state: MediaState): Promise<RequestResult>;
  /**
   * Ends the consultation on the server (ADR 0009). Best effort: without a
   * connection it answers `disconnected` and sends nothing.
   */
  endCall(duration: number, reason: CallEndReason): Promise<RequestResult>;
  getConnection(): SignalingConnection;
  /** Subscribes to the client's events; returns the unsubscribe function. */
  on(listener: SignalingClientListener): () => void;
  /** Removes every listener and disconnects. The client is not reusable. */
  close(): void;
}

type ClientPayload<E extends ClientEventName> = Parameters<
  ClientToServerEvents[E]
>[0];

/** Events the client listens to: the server's and Socket.IO's own. */
export type SignalingSocketEvent =
  ServerEventName | 'connect' | 'disconnect' | 'connect_error';

/**
 * The part of a Socket.IO client socket this module uses. Tests pass a fake;
 * the default is a real socket.io-client socket.
 */
export interface SignalingSocket {
  readonly connected: boolean;
  /** True while connected or while Socket.IO is trying to (re)connect. */
  readonly active: boolean;
  on(event: SignalingSocketEvent, listener: (arg: unknown) => void): void;
  emitWithAck<E extends ClientEventName>(
    event: E,
    payload: ClientPayload<E>,
    timeoutMs: number,
  ): Promise<unknown>;
  connect(): void;
  disconnect(): void;
  removeAllListeners(): void;
}

export type SignalingSocketFactory = (url: string) => SignalingSocket;

/** Socket.IO's reason when the server closed the connection on purpose. */
const SERVER_DISCONNECT_REASON = 'io server disconnect';

/** Socket.IO's reason when this client closed the connection. */
const CLIENT_DISCONNECT_REASON = 'io client disconnect';

interface Validator<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

type AckOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; error: 'timeout' | 'disconnected' | 'invalid-response' };

/**
 * Client of the signaling server. Everything that arrives from the server
 * (events and acknowledgements) is validated with the contracts' Zod
 * schemas before anyone sees it. No React, no WebRTC.
 */
export function createSignalingClient(
  url: string,
  socketFactory: SignalingSocketFactory = createSocketIoSocket,
): SignalingClient {
  const socket = socketFactory(url);
  const listeners = new Set<SignalingClientListener>();
  let request: ConsultationJoin | null = null;
  let joinAttempt = 0;
  let connection: SignalingConnection = 'idle';
  let closed = false;

  const publish = (event: SignalingClientEvent): void => {
    for (const listener of [...listeners]) {
      listener(event);
    }
  };

  const setConnection = (next: SignalingConnection): void => {
    if (next !== connection) {
      connection = next;
      publish({ type: 'connection', connection });
    }
  };

  const requestAck = async <E extends ClientEventName, T>(
    event: E,
    payload: ClientPayload<E>,
    schema: Validator<T>,
  ): Promise<AckOutcome<T>> => {
    let response: unknown;
    try {
      response = await socket.emitWithAck(event, payload, ACK_TIMEOUT_MS);
    } catch {
      // Socket.IO rejects on timeout and when the connection drops before
      // the acknowledgement; the connection state tells them apart.
      return {
        ok: false,
        error: socket.connected ? 'timeout' : 'disconnected',
      };
    }
    const parsed = schema.safeParse(response);
    return parsed.success
      ? { ok: true, value: parsed.data }
      : { ok: false, error: 'invalid-response' };
  };

  const sendJoin = async (): Promise<void> => {
    const current = request;
    if (current === null || closed || !socket.connected) {
      return;
    }
    const attempt = ++joinAttempt;
    const outcome = await requestAck(
      'consultation:join',
      current,
      JoinAckSchema,
    );
    if (closed || attempt !== joinAttempt) {
      // A newer join was sent, or the client was closed: this answer is old.
      return;
    }
    const fail = (error: SignalingError): void => {
      request = null;
      publish({ type: 'join-failed', error });
    };
    /**
     * Without a valid answer, the server may still have bound this
     * connection to the participant, and it refuses a second join on a bound
     * connection (`forbidden`). Closing it makes the next join() open a new
     * one. The connection is closed before the failure is published, so a
     * listener that calls join() right away already gets a new connection.
     */
    const failAndDropConnection = (error: SignalingError): void => {
      socket.disconnect();
      setConnection('idle');
      fail(error);
    };
    if (!outcome.ok) {
      if (outcome.error !== 'disconnected') {
        failAndDropConnection(outcome.error);
      }
      // When disconnected, the next connection sends the join again.
      return;
    }
    const ack = outcome.value;
    if (!ack.ok) {
      // A refused join binds nothing: the connection can be reused.
      fail(ack.error);
      return;
    }
    if (ack.role !== current.role) {
      failAndDropConnection('invalid-response');
      return;
    }
    if (ack.role === 'patient' && current.role === 'patient') {
      request = { ...current, participantToken: ack.participantToken };
    }
    publish({ type: 'joined', ack });
  };

  const listen = <T>(
    event: ServerEventName,
    schema: Validator<T>,
    handle: (payload: T) => void,
  ): void => {
    socket.on(event, (payload) => {
      if (closed) {
        return;
      }
      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        publish({ type: 'invalid-message', event });
        return;
      }
      handle(parsed.data);
    });
  };

  socket.on('connect', () => {
    if (closed) {
      return;
    }
    setConnection('connected');
    void sendJoin();
  });

  socket.on('disconnect', (reason) => {
    if (closed) {
      return;
    }
    // A connection this client closed is not retried: it is idle until the
    // next join(), never "reconnecting".
    setConnection(
      reason === SERVER_DISCONNECT_REASON
        ? 'disconnected'
        : reason === CLIENT_DISCONNECT_REASON
          ? 'idle'
          : 'reconnecting',
    );
  });

  socket.on('connect_error', () => {
    // While active, Socket.IO keeps retrying and the state stays
    // `connecting` or `reconnecting`.
    if (!closed && !socket.active) {
      setConnection('disconnected');
    }
  });

  listen('lobby:patient-waiting', PatientWaitingSchema, ({ patientName }) =>
    publish({ type: 'patient-waiting', patientName }),
  );
  listen('lobby:patient-returned', PatientReturnedSchema, ({ patientName }) =>
    publish({ type: 'patient-returned', patientName }),
  );
  listen('lobby:admitted', EmptyPayloadSchema, () =>
    publish({ type: 'admitted' }),
  );
  listen('lobby:denied', EmptyPayloadSchema, () => {
    // The server disconnects a denied patient: never join again.
    request = null;
    publish({ type: 'denied' });
  });
  listen('peer:left', PeerLeftSchema, ({ reason }) =>
    publish({ type: 'peer-left', reason }),
  );
  listen('signal:description', SessionDescriptionSchema, (description) =>
    publish({ type: 'signal-description', description }),
  );
  listen('signal:candidate', IceCandidateSchema, (candidate) =>
    publish({ type: 'signal-candidate', candidate }),
  );
  listen('call:ended', CallEndSchema, (end) =>
    publish({ type: 'call-ended', end }),
  );
  listen('media:state', MediaStateSchema, (state) =>
    publish({ type: 'media-state', state }),
  );

  /**
   * Sends an event answered with a plain ack. Never rejects.
   * The payload is built by this module from validated values.
   */
  const sendRequest = async <
    E extends Exclude<ClientEventName, 'consultation:join'>,
  >(
    event: E,
    payload: ClientPayload<E>,
  ): Promise<RequestResult> => {
    if (closed || !socket.connected) {
      // Socket.IO would buffer the event and send it before the join on the
      // next connection, where the server would refuse it.
      return { ok: false, error: 'disconnected' };
    }
    const outcome = await requestAck(event, payload, AckSchema);
    if (!outcome.ok) {
      return outcome;
    }
    return outcome.value.ok
      ? { ok: true }
      : { ok: false, error: outcome.value.error };
  };

  return {
    join(next) {
      if (closed) {
        return;
      }
      const parsed = ConsultationJoinSchema.safeParse(next);
      if (!parsed.success) {
        publish({ type: 'join-failed', error: 'invalid-payload' });
        return;
      }
      request = parsed.data;
      if (socket.connected) {
        void sendJoin();
      } else if (!socket.active) {
        setConnection('connecting');
        socket.connect();
      }
      // Otherwise Socket.IO is already (re)connecting: the connect handler
      // sends the join.
    },
    admit: (consultationId) => sendRequest('lobby:admit', { consultationId }),
    deny: (consultationId) => sendRequest('lobby:deny', { consultationId }),
    sendDescription: (description) =>
      sendRequest('signal:description', {
        type: description.type,
        sdp: description.sdp,
      }),
    sendCandidate: (candidate) => sendRequest('signal:candidate', candidate),
    sendMediaState: ({ audio, video }) =>
      sendRequest('media:state', { audio, video }),
    endCall: (duration, reason) =>
      sendRequest('call:end', { duration, reason }),
    getConnection: () => connection,
    on(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      if (closed) {
        return;
      }
      closed = true;
      request = null;
      listeners.clear();
      socket.removeAllListeners();
      socket.disconnect();
    },
  };
}

/** The default socket: socket.io-client, connecting only when asked. */
export function createSocketIoSocket(url: string): SignalingSocket {
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(url, {
    autoConnect: false,
  });
  // The listeners receive `unknown` on purpose: the payloads come from the
  // network and are validated by the caller.
  const untyped = socket as unknown as {
    on(event: string, listener: (arg: unknown) => void): void;
    timeout(ms: number): {
      emitWithAck(event: string, payload: unknown): Promise<unknown>;
    };
  };
  return {
    get connected() {
      return socket.connected;
    },
    get active() {
      return socket.active;
    },
    on: (event, listener) => untyped.on(event, listener),
    emitWithAck: (event, payload, timeoutMs) =>
      untyped.timeout(timeoutMs).emitWithAck(event, payload),
    connect: () => {
      socket.connect();
    },
    disconnect: () => {
      socket.disconnect();
    },
    removeAllListeners: () => {
      socket.removeAllListeners();
    },
  };
}
