import {
  DisplayNameSchema,
  DoctorKeySchema,
  ParticipantTokenSchema,
} from '@teleconsulta/contracts';

/**
 * Credentials kept in sessionStorage: per tab, gone when the tab closes,
 * never in the URL. The doctor key proves the doctor role; the participant
 * token lets the patient keep their seat after a reload (ADR 0009).
 */

type SessionStore = Pick<Storage, 'getItem' | 'setItem'>;

const doctorKeyItem = (consultationId: string) =>
  `teleconsulta:doctor-key:${consultationId}`;
const participantTokenItem = (consultationId: string) =>
  `teleconsulta:participant-token:${consultationId}`;
const patientNameItem = (consultationId: string) =>
  `teleconsulta:patient-name:${consultationId}`;

function defaultStore(): SessionStore | null {
  try {
    return window.sessionStorage;
  } catch (error: unknown) {
    // Storage blocked by the browser: the credentials last until the page
    // closes, which only costs the reload recovery.
    console.warn('sessionStorage unavailable', error);
    return null;
  }
}

function read<T>(
  item: string,
  schema: {
    safeParse(value: unknown): { success: true; data: T } | { success: false };
  },
  store: SessionStore | null,
): T | null {
  const parsed = schema.safeParse(store?.getItem(item));
  return parsed.success ? parsed.data : null;
}

function write(item: string, value: string, store: SessionStore | null): void {
  try {
    store?.setItem(item, value);
  } catch (error: unknown) {
    // Quota or privacy mode: same consequence as above.
    console.warn('Could not save to sessionStorage', error);
  }
}

export function loadDoctorKey(
  consultationId: string,
  store = defaultStore(),
): string | null {
  return read(doctorKeyItem(consultationId), DoctorKeySchema, store);
}

export function saveDoctorKey(
  consultationId: string,
  doctorKey: string,
  store = defaultStore(),
): void {
  write(doctorKeyItem(consultationId), doctorKey, store);
}

export function loadParticipantToken(
  consultationId: string,
  store = defaultStore(),
): string | null {
  return read(
    participantTokenItem(consultationId),
    ParticipantTokenSchema,
    store,
  );
}

export function saveParticipantToken(
  consultationId: string,
  token: string,
  store = defaultStore(),
): void {
  write(participantTokenItem(consultationId), token, store);
}

export function loadPatientName(
  consultationId: string,
  store = defaultStore(),
): string | null {
  return read(patientNameItem(consultationId), DisplayNameSchema, store);
}

export function savePatientName(
  consultationId: string,
  name: string,
  store = defaultStore(),
): void {
  write(patientNameItem(consultationId), name, store);
}
