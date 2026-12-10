import { z } from 'zod';
import { DisplayNameSchema, ParticipantTokenSchema } from './consultation.js';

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
  /** Too many messages of one kind from this connection (media:state). */
  'rate-limited',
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

/** Where the patient is in the waiting room. */
export const PatientStatusSchema = z.enum(['waiting', 'admitted']);

export type PatientStatus = z.infer<typeof PatientStatusSchema>;

/**
 * Successful join of a patient. The participant token (new on the first
 * join, the same one on a return) lets the patient take their seat back
 * after a reconnection; the status says where they are, so a returning
 * patient resumes waiting or the admitted call.
 */
export const PatientJoinSuccessSchema = z.object({
  ok: z.literal(true),
  role: z.literal('patient'),
  participantToken: ParticipantTokenSchema,
  status: PatientStatusSchema,
});

/**
 * Successful join of a doctor. The doctor key already proves the role, so
 * there is no token. `patient` tells a doctor who joins late or reloads the
 * page whether a patient is waiting or already admitted.
 */
export const DoctorJoinSuccessSchema = z.object({
  ok: z.literal(true),
  role: z.literal('doctor'),
  patient: z
    .object({
      name: DisplayNameSchema,
      status: PatientStatusSchema,
    })
    .nullable(),
});

/** Acknowledgement of consultation:join. */
export const JoinAckSchema = z.union([
  PatientJoinSuccessSchema,
  DoctorJoinSuccessSchema,
  AckFailureSchema,
]);

export type JoinAck = z.infer<typeof JoinAckSchema>;
