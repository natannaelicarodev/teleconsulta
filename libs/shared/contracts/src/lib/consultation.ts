import { z } from 'zod';

/** Consultations are identified by a random UUID created by the server. */
export const ConsultationIdSchema = z.uuid();

export type ConsultationId = z.infer<typeof ConsultationIdSchema>;

/**
 * 32 random bytes encoded as base64url without padding (43 characters).
 * Used for the doctor key and the patient's participant token.
 */
export const SecretTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, 'Expected 32 bytes encoded as base64url');

/** Proves the doctor role of a consultation. Never part of a URL. */
export const DoctorKeySchema = SecretTokenSchema;

/** Lets a patient take back their own seat after reconnecting. */
export const ParticipantTokenSchema = SecretTokenSchema;

export const DISPLAY_NAME_MAX_LENGTH = 60;

/**
 * Name shown to the other participant. Trimmed, 1 to 60 characters, with no
 * control characters (line breaks, NUL, escape sequences) and no
 * bidirectional embedding, override or isolate characters (U+202A–U+202E,
 * U+2066–U+2069), which would reorder what the doctor reads and what a
 * screen reader announces. Other format characters stay allowed: the
 * zero-width joiner is part of composed emoji.
 */
export const DisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(DISPLAY_NAME_MAX_LENGTH)
  .regex(
    /^[^\p{Cc}\u202A-\u202E\u2066-\u2069]*$/u,
    'Control and bidirectional formatting characters are not allowed',
  );

export const PARTICIPANT_ROLES = ['doctor', 'patient'] as const;

export const ParticipantRoleSchema = z.enum(PARTICIPANT_ROLES);

export type ParticipantRole = z.infer<typeof ParticipantRoleSchema>;

/** POST /consultations: 201 body. */
export const CreateConsultationResponseSchema = z.object({
  consultationId: ConsultationIdSchema,
  doctorKey: DoctorKeySchema,
});

export type CreateConsultationResponse = z.infer<
  typeof CreateConsultationResponseSchema
>;

/** GET /consultations/:id: 200 body. Never includes the doctor key. */
export const ConsultationStatusResponseSchema = z.object({
  consultationId: ConsultationIdSchema,
  status: z.literal('open'),
});

export type ConsultationStatusResponse = z.infer<
  typeof ConsultationStatusResponseSchema
>;
