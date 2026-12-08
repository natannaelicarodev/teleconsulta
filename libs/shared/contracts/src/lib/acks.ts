import { z } from 'zod';
import { ParticipantTokenSchema } from './consultation.js';

/**
 * Why the server refused a client event. Sent in the Socket.IO
 * acknowledgement, never as a thrown error.
 */
export const ACK_ERRORS = [
  'invalid-payload',
  'not-found',
  'forbidden',
  'room-full',
  'not-admitted',
] as const;

export const AckErrorSchema = z.enum(ACK_ERRORS);

export type AckError = z.infer<typeof AckErrorSchema>;

const AckFailureSchema = z.object({
  ok: z.literal(false),
  error: AckErrorSchema,
});

/** Acknowledgement of every client event except consultation:join. */
export const AckSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  AckFailureSchema,
]);

export type Ack = z.infer<typeof AckSchema>;

/**
 * Acknowledgement of consultation:join. A patient receives a participant
 * token to take their seat back after a reconnection; a doctor does not
 * (the doctor key already does that).
 */
export const JoinAckSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    participantToken: ParticipantTokenSchema.optional(),
  }),
  AckFailureSchema,
]);

export type JoinAck = z.infer<typeof JoinAckSchema>;
