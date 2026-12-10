import { z } from 'zod';
import type { Ack, JoinAck } from './acks.js';
import {
  ConsultationIdSchema,
  DisplayNameSchema,
  DoctorKeySchema,
  ParticipantTokenSchema,
} from './consultation.js';

/**
 * Socket.IO events between the browsers and the signaling server
 * (docs/plano-fase-1.md, "Protocolo de sinalização"). Every payload is
 * validated with these schemas on both sides: the server validates what
 * clients send, and clients validate what the server sends.
 *
 * Client payloads use strict objects: unknown keys are rejected instead of
 * silently relayed to the other participant.
 */

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

/**
 * consultation:join. A doctor must prove the role with the doctor key; a
 * patient may send the participant token received in an earlier join to
 * take their seat back after a reconnection.
 */
export const ConsultationJoinSchema = z.discriminatedUnion('role', [
  z.strictObject({
    consultationId: ConsultationIdSchema,
    role: z.literal('doctor'),
    displayName: DisplayNameSchema,
    doctorKey: DoctorKeySchema,
  }),
  z.strictObject({
    consultationId: ConsultationIdSchema,
    role: z.literal('patient'),
    displayName: DisplayNameSchema,
    participantToken: ParticipantTokenSchema.optional(),
  }),
]);

export type ConsultationJoin = z.infer<typeof ConsultationJoinSchema>;

/** lobby:admit and lobby:deny (doctor → server). */
export const LobbyDecisionSchema = z.strictObject({
  consultationId: ConsultationIdSchema,
});

export type LobbyDecision = z.infer<typeof LobbyDecisionSchema>;

/** lobby:patient-waiting (server → doctor). */
export const PatientWaitingSchema = z.strictObject({
  patientName: DisplayNameSchema,
});

export type PatientWaiting = z.infer<typeof PatientWaitingSchema>;

/**
 * lobby:patient-returned (server → doctor): the admitted patient dropped and
 * came back within the 60 s seat reservation (ADR 0009). A patient who is
 * still waiting is announced with lobby:patient-waiting instead.
 */
export const PatientReturnedSchema = z.strictObject({
  patientName: DisplayNameSchema,
});

export type PatientReturned = z.infer<typeof PatientReturnedSchema>;

/** lobby:admitted and lobby:denied (server → patient): no data. */
export const EmptyPayloadSchema = z.strictObject({});

export type EmptyPayload = z.infer<typeof EmptyPayloadSchema>;

// ---------------------------------------------------------------------------
// WebRTC signals, relayed between the doctor and the admitted patient
// ---------------------------------------------------------------------------

/**
 * Generous for an SDP with audio, video, a data channel and screen sharing,
 * and still below the server's 64 KB Socket.IO message limit.
 */
export const SDP_MAX_LENGTH = 60_000;

/**
 * signal:description. Mirrors RTCSessionDescriptionInit without depending on
 * DOM types. Only offers and answers travel: in perfect negotiation a
 * rollback is applied locally and never sent over the network.
 */
export const SessionDescriptionSchema = z.strictObject({
  type: z.enum(['offer', 'answer']),
  sdp: z.string().min(1).max(SDP_MAX_LENGTH),
});

export type SessionDescription = z.infer<typeof SessionDescriptionSchema>;

export const ICE_CANDIDATE_MAX_LENGTH = 1_000;

/**
 * signal:candidate. Mirrors RTCIceCandidateInit. An empty candidate string
 * is valid: it marks the end of candidates.
 */
export const IceCandidateSchema = z.strictObject({
  candidate: z.string().max(ICE_CANDIDATE_MAX_LENGTH),
  sdpMid: z.string().max(64).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(65_535).nullable().optional(),
  usernameFragment: z.string().max(256).nullable().optional(),
});

export type IceCandidate = z.infer<typeof IceCandidateSchema>;

// ---------------------------------------------------------------------------
// End of the call
// ---------------------------------------------------------------------------

/** peer:left (server → client): the other participant left or dropped. */
export const PeerLeftSchema = z.strictObject({
  reason: z.enum(['left', 'disconnected', 'denied']),
});

export type PeerLeft = z.infer<typeof PeerLeftSchema>;

/**
 * Why a call ended: someone hung up, the connection was lost, or it never
 * connected. Lets the other side show the real reason.
 */
export const CallEndReasonSchema = z.enum([
  'hang-up',
  'connection-lost',
  'connect-failed',
]);

export type CallEndReason = z.infer<typeof CallEndReasonSchema>;

/**
 * call:end (client → server) and call:ended (server → other client). The
 * server ends the consultation and relays the payload unchanged. Without a
 * reason it counts as 'hang-up'.
 */
export const CallEndSchema = z.strictObject({
  /** Call duration in whole seconds. */
  duration: z.number().int().min(0),
  reason: CallEndReasonSchema.optional(),
});

export type CallEnd = z.infer<typeof CallEndSchema>;

// ---------------------------------------------------------------------------
// Media state
// ---------------------------------------------------------------------------

/**
 * media:state (client → server → other client): whether this side's
 * microphone and camera are on. The server keeps the last one of each side
 * and hands it to who rejoins. Strict: extra fields are refused.
 */
export const MediaStateSchema = z.strictObject({
  audio: z.boolean(),
  video: z.boolean(),
});

export type MediaState = z.infer<typeof MediaStateSchema>;

// ---------------------------------------------------------------------------
// Event maps
// ---------------------------------------------------------------------------

/** Schemas of the events clients send, by event name. */
export const clientEventSchemas = {
  'consultation:join': ConsultationJoinSchema,
  'lobby:admit': LobbyDecisionSchema,
  'lobby:deny': LobbyDecisionSchema,
  'signal:description': SessionDescriptionSchema,
  'signal:candidate': IceCandidateSchema,
  'call:end': CallEndSchema,
  'media:state': MediaStateSchema,
} as const;

/** Schemas of the events the server sends, by event name. */
export const serverEventSchemas = {
  'lobby:patient-waiting': PatientWaitingSchema,
  'lobby:patient-returned': PatientReturnedSchema,
  'lobby:admitted': EmptyPayloadSchema,
  'lobby:denied': EmptyPayloadSchema,
  'signal:description': SessionDescriptionSchema,
  'signal:candidate': IceCandidateSchema,
  'peer:left': PeerLeftSchema,
  'call:ended': CallEndSchema,
  'media:state': MediaStateSchema,
} as const;

export type ClientEventName = keyof typeof clientEventSchemas;
export type ServerEventName = keyof typeof serverEventSchemas;

/**
 * Typing for Socket.IO (`Server<ClientToServerEvents, ServerToClientEvents>`
 * and `Socket<ServerToClientEvents, ClientToServerEvents>`). The types say
 * what a well-behaved peer sends; the receiving side still validates with
 * the schemas above, because the data comes from the network.
 */
export interface ClientToServerEvents {
  'consultation:join': (
    payload: ConsultationJoin,
    ack: (response: JoinAck) => void,
  ) => void;
  'lobby:admit': (payload: LobbyDecision, ack: (response: Ack) => void) => void;
  'lobby:deny': (payload: LobbyDecision, ack: (response: Ack) => void) => void;
  'signal:description': (
    payload: SessionDescription,
    ack: (response: Ack) => void,
  ) => void;
  'signal:candidate': (
    payload: IceCandidate,
    ack: (response: Ack) => void,
  ) => void;
  'call:end': (payload: CallEnd, ack: (response: Ack) => void) => void;
  'media:state': (payload: MediaState, ack: (response: Ack) => void) => void;
}

export interface ServerToClientEvents {
  'lobby:patient-waiting': (payload: PatientWaiting) => void;
  'lobby:patient-returned': (payload: PatientReturned) => void;
  'lobby:admitted': (payload: EmptyPayload) => void;
  'lobby:denied': (payload: EmptyPayload) => void;
  'signal:description': (payload: SessionDescription) => void;
  'signal:candidate': (payload: IceCandidate) => void;
  'peer:left': (payload: PeerLeft) => void;
  'call:ended': (payload: CallEnd) => void;
  'media:state': (payload: MediaState) => void;
}
