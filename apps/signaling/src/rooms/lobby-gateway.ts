import {
  CallEndSchema,
  ConsultationJoinSchema,
  IceCandidateSchema,
  LobbyDecisionSchema,
  MediaStateSchema,
  SessionDescriptionSchema,
  type Ack,
  type ClientToServerEvents,
  type JoinAck,
  type ServerToClientEvents,
} from '@teleconsulta/contracts';
import type { FastifyBaseLogger } from 'fastify';
import type { Server, Socket } from 'socket.io';
import type { Clock, ConsultationStore } from './consultation-store';

/** media:state per connection: at most this many per window (sliding). */
export const MEDIA_STATE_LIMIT = 5;
export const MEDIA_STATE_WINDOW_MS = 1_000;

type LobbyServer = Server<ClientToServerEvents, ServerToClientEvents>;
type LobbySocket = Socket<ClientToServerEvents, ServerToClientEvents>;

/**
 * Socket.IO handlers for the waiting room and the signal relay.
 *
 * - Every payload is validated with the contracts' Zod schemas before any
 *   effect; an invalid one gets `invalid-payload` and the connection stays.
 * - Events without an acknowledgement callback are ignored: every client
 *   event in the protocol expects one.
 * - Messages go to a single connection id (each socket is in a room named
 *   after its id), never broadcast to the consultation.
 * - Logs carry only the consultation id, the role and what happened: never
 *   names, keys, tokens, SDP or ICE candidates (LGPD, CLAUDE.md).
 */
export function registerLobbyGateway(
  io: LobbyServer,
  store: ConsultationStore,
  log: FastifyBaseLogger,
  clock: Clock,
): void {
  const disconnectConnection = (connectionId: string | null): void => {
    if (connectionId !== null) {
      io.sockets.sockets.get(connectionId)?.disconnect();
    }
  };

  io.on('connection', (socket: LobbySocket) => {
    /** Who just joined gets the other side's last media:state, after the ack. */
    const sendPeerMediaState = (): void => {
      const state = store.peerMediaStateFor(socket.id);
      if (state !== null) {
        socket.emit('media:state', state);
      }
    };
    /** When this connection's recent media:state messages arrived. */
    const mediaStateTimes: number[] = [];

    socket.on('consultation:join', (payload: unknown, ack: unknown) => {
      const respond = acknowledger<JoinAck>(ack);
      const join = parse(ConsultationJoinSchema, payload, respond);
      if (!respond || !join) {
        return;
      }

      if (join.role === 'doctor') {
        const result = store.joinDoctor(
          join.consultationId,
          join.doctorKey,
          socket.id,
        );
        if (!result.ok) {
          log.info(
            {
              consultationId: join.consultationId,
              role: 'doctor',
              error: result.error,
            },
            'join refused',
          );
          respond({ ok: false, error: result.error });
          return;
        }
        // The replaced connection is already unbound: closing it sends no
        // peer:left.
        disconnectConnection(result.replacedConnectionId);
        log.info(
          {
            consultationId: join.consultationId,
            role: 'doctor',
            replaced: result.replacedConnectionId !== null,
          },
          'joined',
        );
        respond({ ok: true, role: 'doctor', patient: result.patient });
        sendPeerMediaState();
        return;
      }

      const result = store.joinPatient(
        join.consultationId,
        join.displayName,
        join.participantToken,
        socket.id,
      );
      if (!result.ok) {
        log.info(
          {
            consultationId: join.consultationId,
            role: 'patient',
            error: result.error,
          },
          'join refused',
        );
        respond({ ok: false, error: result.error });
        return;
      }
      disconnectConnection(result.replacedConnectionId);
      log.info(
        {
          consultationId: join.consultationId,
          role: 'patient',
          status: result.status,
          replaced: result.replacedConnectionId !== null,
        },
        'joined',
      );
      respond({
        ok: true,
        role: 'patient',
        participantToken: result.participantToken,
        status: result.status,
      });
      sendPeerMediaState();

      if (result.doctorConnectionId !== null && result.notifyDoctor !== null) {
        const event =
          result.notifyDoctor === 'waiting'
            ? 'lobby:patient-waiting'
            : 'lobby:patient-returned';
        io.to(result.doctorConnectionId).emit(event, {
          patientName: join.displayName,
        });
      }
    });

    socket.on('lobby:admit', (payload: unknown, ack: unknown) => {
      const respond = acknowledger<Ack>(ack);
      const decision = parse(LobbyDecisionSchema, payload, respond);
      if (!respond || !decision) {
        return;
      }
      const result = store.admit(decision.consultationId, socket.id);
      if (!result.ok) {
        respond({ ok: false, error: result.error });
        return;
      }
      log.info({ consultationId: decision.consultationId }, 'patient admitted');
      respond({ ok: true });
      io.to(result.patientConnectionId).emit('lobby:admitted', {});
    });

    socket.on('lobby:deny', (payload: unknown, ack: unknown) => {
      const respond = acknowledger<Ack>(ack);
      const decision = parse(LobbyDecisionSchema, payload, respond);
      if (!respond || !decision) {
        return;
      }
      const result = store.deny(decision.consultationId, socket.id);
      if (!result.ok) {
        respond({ ok: false, error: result.error });
        return;
      }
      log.info({ consultationId: decision.consultationId }, 'patient denied');
      respond({ ok: true });
      const patient = io.sockets.sockets.get(result.patientConnectionId);
      // The event is queued before the disconnect packet on the same
      // connection, so the patient receives it before being disconnected.
      patient?.emit('lobby:denied', {});
      patient?.disconnect();
    });

    socket.on('signal:description', (payload: unknown, ack: unknown) => {
      const respond = acknowledger<Ack>(ack);
      const description = parse(SessionDescriptionSchema, payload, respond);
      if (!respond || !description) {
        return;
      }
      relay(respond, (peer) =>
        io.to(peer).emit('signal:description', description),
      );
    });

    socket.on('signal:candidate', (payload: unknown, ack: unknown) => {
      const respond = acknowledger<Ack>(ack);
      const candidate = parse(IceCandidateSchema, payload, respond);
      if (!respond || !candidate) {
        return;
      }
      relay(respond, (peer) => io.to(peer).emit('signal:candidate', candidate));
    });

    socket.on('call:end', (payload: unknown, ack: unknown) => {
      const respond = acknowledger<Ack>(ack);
      const end = parse(CallEndSchema, payload, respond);
      if (!respond || !end) {
        return;
      }
      const result = store.end(socket.id);
      if (!result.ok) {
        respond({ ok: false, error: result.error });
        return;
      }
      if (result.peerConnectionId !== null) {
        io.to(result.peerConnectionId).emit('call:ended', end);
      }
      log.info(
        {
          consultationId: result.consultationId,
          role: result.role,
          reason: end.reason ?? 'hang-up',
        },
        'consultation ended',
      );
      respond({ ok: true });
    });

    socket.on('media:state', (payload: unknown, ack: unknown) => {
      const respond = acknowledger<Ack>(ack);
      if (!respond) {
        return;
      }
      // Counted before validation: invalid messages also cost.
      const now = clock.now();
      while (
        mediaStateTimes.length > 0 &&
        now - (mediaStateTimes[0] ?? now) >= MEDIA_STATE_WINDOW_MS
      ) {
        mediaStateTimes.shift();
      }
      if (mediaStateTimes.length >= MEDIA_STATE_LIMIT) {
        respond({ ok: false, error: 'rate-limited' });
        return;
      }
      mediaStateTimes.push(now);

      const parsed = parse(MediaStateSchema, payload, respond);
      if (!parsed) {
        return;
      }
      // A new object with only the known fields: never the received one.
      const state = { audio: parsed.audio, video: parsed.video };
      const result = store.setMediaState(socket.id, state);
      if (!result.ok) {
        respond({ ok: false, error: result.error });
        return;
      }
      // The same state again is not relayed.
      if (result.changed && result.peerConnectionId !== null) {
        io.to(result.peerConnectionId).emit('media:state', state);
      }
      respond({ ok: true });
    });

    socket.on('disconnect', () => {
      const left = store.disconnect(socket.id);
      if (!left) {
        return;
      }
      log.info(
        { consultationId: left.consultationId, role: left.role },
        'participant disconnected',
      );
      if (left.peerConnectionId !== null) {
        io.to(left.peerConnectionId).emit('peer:left', {
          reason: 'disconnected',
        });
      }
    });

    function relay(
      respond: (response: Ack) => void,
      send: (peerConnectionId: string) => void,
    ): void {
      const peer = store.peerOf(socket.id);
      if (!peer.ok) {
        respond({ ok: false, error: peer.error });
        return;
      }
      send(peer.peerConnectionId);
      respond({ ok: true });
    }
  });
}

/** The acknowledgement callback, or null if the client sent none. */
function acknowledger<T>(ack: unknown): ((response: T) => void) | null {
  return typeof ack === 'function' ? (response: T) => ack(response) : null;
}

/**
 * Validates a payload. On failure, answers `invalid-payload` and returns
 * null. Zod's error is not logged: it would echo the payload.
 */
function parse<T>(
  schema: {
    safeParse(value: unknown): { success: true; data: T } | { success: false };
  },
  payload: unknown,
  respond: ((response: { ok: false; error: 'invalid-payload' }) => void) | null,
): T | null {
  const result = schema.safeParse(payload);
  if (!result.success) {
    respond?.({ ok: false, error: 'invalid-payload' });
    return null;
  }
  return result.data;
}
