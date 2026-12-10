import { randomUUID } from 'node:crypto';
import type {
  AckError,
  MediaState,
  ParticipantRole,
  PatientStatus,
} from '@teleconsulta/contracts';
import { generateSecretToken, secretsMatch } from './secrets';

/**
 * In-memory consultations and waiting room state (ADR 0009). No I/O and no
 * timers: expiry is checked lazily against an injectable clock, so tests
 * control time and a sleeping server holds no pending work.
 */

/** After the patient drops, their seat waits this long for their token. */
export const PATIENT_SEAT_RESERVATION_MS = 60_000;
/** A consultation nobody ever joined expires after this. */
export const UNUSED_CONSULTATION_TTL_MS = 15 * 60_000;
/** A consultation expires this long after its last participant left. */
export const EMPTY_CONSULTATION_TTL_MS = 2 * 60 * 60_000;
/** Above this, the oldest idle consultation is discarded to make room. */
export const MAX_CONSULTATIONS = 500;

export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

interface PatientSeat {
  name: string;
  token: string;
  status: PatientStatus;
  /** null while the patient is away and the seat is reserved. */
  connectionId: string | null;
  reservedUntil: number | null;
}

interface Consultation {
  id: string;
  doctorKey: string;
  createdAt: number;
  /** Someone has joined at least once. */
  used: boolean;
  /** When the last participant left; null while someone is connected. */
  emptySince: number | null;
  doctorConnectionId: string | null;
  patient: PatientSeat | null;
  /** Tokens of refused patients: refused only by token (ADR 0009). */
  deniedTokens: string[];
  /**
   * Last media:state of each side, handed to who rejoins. Reset when the
   * seat goes to another patient; deleted with the consultation.
   */
  mediaStates: Record<ParticipantRole, MediaState | null>;
}

interface Binding {
  consultationId: string;
  role: ParticipantRole;
}

type StoreError = Extract<
  AckError,
  'not-found' | 'forbidden' | 'room-full' | 'not-admitted'
>;

type Result<T> = ({ ok: true } & T) | { ok: false; error: StoreError };

export type CreateResult =
  | { ok: true; consultationId: string; doctorKey: string }
  | { ok: false; error: 'capacity' };

export type DoctorJoinResult = Result<{
  /** Previous connection of the doctor, to be closed without peer:left. */
  replacedConnectionId: string | null;
  /** The connected patient, if any. A patient who is away is not reported. */
  patient: { name: string; status: PatientStatus } | null;
  patientConnectionId: string | null;
}>;

export type PatientJoinResult = Result<{
  participantToken: string;
  status: PatientStatus;
  replacedConnectionId: string | null;
  doctorConnectionId: string | null;
  /**
   * What to tell the doctor: a new patient or a waiting one who came back is
   * "waiting"; an admitted one who came back is "returned". Replacing a live
   * connection (the server had not noticed the drop yet) tells nothing.
   */
  notifyDoctor: 'waiting' | 'returned' | null;
}>;

export type DecisionResult = Result<{ patientConnectionId: string }>;

export interface DisconnectResult {
  consultationId: string;
  role: ParticipantRole;
  peerConnectionId: string | null;
}

export class ConsultationStore {
  private readonly consultations = new Map<string, Consultation>();
  private readonly bindings = new Map<string, Binding>();

  constructor(private readonly clock: Clock = systemClock) {}

  get size(): number {
    this.purge();
    return this.consultations.size;
  }

  create(): CreateResult {
    this.purge();
    if (this.consultations.size >= MAX_CONSULTATIONS && !this.evictIdle()) {
      return { ok: false, error: 'capacity' };
    }
    const consultation: Consultation = {
      id: randomUUID(),
      doctorKey: generateSecretToken(),
      createdAt: this.clock.now(),
      used: false,
      emptySince: null,
      doctorConnectionId: null,
      patient: null,
      deniedTokens: [],
      mediaStates: { doctor: null, patient: null },
    };
    this.consultations.set(consultation.id, consultation);
    return {
      ok: true,
      consultationId: consultation.id,
      doctorKey: consultation.doctorKey,
    };
  }

  exists(consultationId: string): boolean {
    this.purge();
    return this.consultations.has(consultationId);
  }

  joinDoctor(
    consultationId: string,
    doctorKey: string,
    connectionId: string,
  ): DoctorJoinResult {
    this.purge();
    const consultation = this.consultations.get(consultationId);
    if (!consultation) {
      return { ok: false, error: 'not-found' };
    }
    if (
      this.bindings.has(connectionId) ||
      !secretsMatch(consultation.doctorKey, doctorKey)
    ) {
      return { ok: false, error: 'forbidden' };
    }

    const replacedConnectionId = consultation.doctorConnectionId;
    if (replacedConnectionId !== null) {
      this.bindings.delete(replacedConnectionId);
    }
    consultation.doctorConnectionId = connectionId;
    this.bindings.set(connectionId, { consultationId, role: 'doctor' });
    this.markConnected(consultation);

    const seat = consultation.patient;
    const present = seat !== null && seat.connectionId !== null;
    return {
      ok: true,
      replacedConnectionId,
      patient: present ? { name: seat.name, status: seat.status } : null,
      patientConnectionId: present ? seat.connectionId : null,
    };
  }

  joinPatient(
    consultationId: string,
    displayName: string,
    participantToken: string | undefined,
    connectionId: string,
  ): PatientJoinResult {
    this.purge();
    const consultation = this.consultations.get(consultationId);
    if (!consultation) {
      return { ok: false, error: 'not-found' };
    }
    if (this.bindings.has(connectionId)) {
      return { ok: false, error: 'forbidden' };
    }
    if (
      participantToken !== undefined &&
      consultation.deniedTokens.some((denied) =>
        secretsMatch(denied, participantToken),
      )
    ) {
      return { ok: false, error: 'forbidden' };
    }

    const seat = consultation.patient;
    if (seat !== null) {
      if (
        participantToken === undefined ||
        !secretsMatch(seat.token, participantToken)
      ) {
        return { ok: false, error: 'room-full' };
      }
      const replacedConnectionId = seat.connectionId;
      const cameBack = replacedConnectionId === null;
      if (replacedConnectionId !== null) {
        this.bindings.delete(replacedConnectionId);
      }
      seat.connectionId = connectionId;
      seat.reservedUntil = null;
      seat.name = displayName;
      this.bindings.set(connectionId, { consultationId, role: 'patient' });
      this.markConnected(consultation);
      return {
        ok: true,
        participantToken: seat.token,
        status: seat.status,
        replacedConnectionId,
        doctorConnectionId: consultation.doctorConnectionId,
        notifyDoctor: !cameBack
          ? null
          : seat.status === 'admitted'
            ? 'returned'
            : 'waiting',
      };
    }

    // Free seat. An expired token is no longer honored: a new seat with a
    // new token.
    const newSeat: PatientSeat = {
      name: displayName,
      token: generateSecretToken(),
      status: 'waiting',
      connectionId,
      reservedUntil: null,
    };
    consultation.patient = newSeat;
    // The only place a seat goes to another patient (after a refusal or an
    // expired reservation): the previous call's media state must not leak.
    consultation.mediaStates = { doctor: null, patient: null };
    this.bindings.set(connectionId, { consultationId, role: 'patient' });
    this.markConnected(consultation);
    return {
      ok: true,
      participantToken: newSeat.token,
      status: 'waiting',
      replacedConnectionId: null,
      doctorConnectionId: consultation.doctorConnectionId,
      notifyDoctor: 'waiting',
    };
  }

  admit(consultationId: string, connectionId: string): DecisionResult {
    const checked = this.waitingPatientFor(consultationId, connectionId);
    if (!checked.ok) {
      return checked;
    }
    checked.seat.status = 'admitted';
    return { ok: true, patientConnectionId: checked.patientConnectionId };
  }

  deny(consultationId: string, connectionId: string): DecisionResult {
    const checked = this.waitingPatientFor(consultationId, connectionId);
    if (!checked.ok) {
      return checked;
    }
    checked.consultation.deniedTokens.push(checked.seat.token);
    checked.consultation.patient = null;
    // The refused patient's connection is closed by the gateway; unbinding
    // first keeps that close from producing a peer:left.
    this.bindings.delete(checked.patientConnectionId);
    return { ok: true, patientConnectionId: checked.patientConnectionId };
  }

  /**
   * The other participant, for relaying WebRTC signals: only between the
   * doctor and an admitted patient, both connected.
   */
  peerOf(
    connectionId: string,
  ): { ok: true; peerConnectionId: string } | { ok: false; error: StoreError } {
    const binding = this.bindings.get(connectionId);
    const consultation = binding
      ? this.consultations.get(binding.consultationId)
      : undefined;
    const seat = consultation?.patient;
    if (
      !binding ||
      !consultation ||
      !seat ||
      seat.status !== 'admitted' ||
      seat.connectionId === null ||
      consultation.doctorConnectionId === null
    ) {
      return { ok: false, error: 'not-admitted' };
    }
    return {
      ok: true,
      peerConnectionId:
        binding.role === 'doctor'
          ? seat.connectionId
          : consultation.doctorConnectionId,
    };
  }

  /**
   * media:state: records the sender's microphone and camera, even with the
   * other side away, so who rejoins gets it. Only once the patient is
   * admitted (and the reservation, if any, has not expired). `changed` is
   * false when it equals the last one recorded for that side.
   */
  setMediaState(
    connectionId: string,
    state: MediaState,
  ):
    | { ok: true; changed: boolean; peerConnectionId: string | null }
    | { ok: false; error: 'not-admitted' } {
    // Without this, an expired reservation would still look admitted.
    this.purge();
    const binding = this.bindings.get(connectionId);
    const consultation = binding
      ? this.consultations.get(binding.consultationId)
      : undefined;
    const seat = consultation?.patient;
    if (!binding || !consultation || seat?.status !== 'admitted') {
      return { ok: false, error: 'not-admitted' };
    }
    const previous = consultation.mediaStates[binding.role];
    const changed =
      previous === null ||
      previous.audio !== state.audio ||
      previous.video !== state.video;
    consultation.mediaStates[binding.role] = {
      audio: state.audio,
      video: state.video,
    };
    return {
      ok: true,
      changed,
      peerConnectionId:
        binding.role === 'doctor'
          ? seat.connectionId
          : consultation.doctorConnectionId,
    };
  }

  /**
   * The other side's last media:state, for who just joined. Only with an
   * admitted patient, connected or within the reservation: a doctor who
   * comes back while the admitted patient is away still gets it.
   */
  peerMediaStateFor(connectionId: string): MediaState | null {
    const binding = this.bindings.get(connectionId);
    const consultation = binding
      ? this.consultations.get(binding.consultationId)
      : undefined;
    if (!binding || consultation?.patient?.status !== 'admitted') {
      return null;
    }
    const other = binding.role === 'doctor' ? 'patient' : 'doctor';
    const state = consultation.mediaStates[other];
    return state === null ? null : { ...state };
  }

  /**
   * call:end: the doctor or the admitted patient ends the consultation, with
   * or without the other side connected. The consultation and every binding
   * to it are deleted, so a later join, GET /consultations/:id or
   * /ice-servers gets not-found, a relay gets not-admitted, a reserved seat
   * cannot bring it back, and closing the sockets produces no peer:left.
   * Before the admission nothing ends: not-admitted, nothing changes.
   */
  end(connectionId: string):
    | {
        ok: true;
        consultationId: string;
        role: ParticipantRole;
        peerConnectionId: string | null;
      }
    | { ok: false; error: 'not-admitted' } {
    const binding = this.bindings.get(connectionId);
    const consultation = binding
      ? this.consultations.get(binding.consultationId)
      : undefined;
    const seat = consultation?.patient;
    if (!binding || !consultation || seat?.status !== 'admitted') {
      return { ok: false, error: 'not-admitted' };
    }
    const peerConnectionId =
      binding.role === 'doctor'
        ? seat.connectionId
        : consultation.doctorConnectionId;
    for (const id of [consultation.doctorConnectionId, seat.connectionId]) {
      if (id !== null) {
        this.bindings.delete(id);
      }
    }
    this.consultations.delete(consultation.id);
    return {
      ok: true,
      consultationId: consultation.id,
      role: binding.role,
      peerConnectionId,
    };
  }

  /**
   * Who may receive TURN credentials (GET /ice-servers, ADR 0011): the
   * doctor (doctorKey) or the patient (participantToken) of a consultation
   * whose patient is already admitted. Before the admission nobody gets
   * them: otherwise anyone could create a consultation, take its doctorKey
   * and generate TURN credentials.
   */
  authorizeIceServers(
    consultationId: string,
    credential: string,
  ):
    | { ok: true; role: ParticipantRole }
    | { ok: false; error: 'not-found' | 'forbidden' } {
    this.purge();
    const consultation = this.consultations.get(consultationId);
    if (!consultation) {
      return { ok: false, error: 'not-found' };
    }
    const seat = consultation.patient;
    // Both comparisons always run, so the time taken does not say which
    // credential was close.
    const isDoctor = secretsMatch(consultation.doctorKey, credential);
    const isPatient = seat !== null && secretsMatch(seat.token, credential);
    if ((!isDoctor && !isPatient) || seat?.status !== 'admitted') {
      return { ok: false, error: 'forbidden' };
    }
    return { ok: true, role: isDoctor ? 'doctor' : 'patient' };
  }

  /**
   * A connection closed. Returns null when it was not bound (never joined,
   * replaced or refused): those closes produce no peer:left.
   */
  disconnect(connectionId: string): DisconnectResult | null {
    const binding = this.bindings.get(connectionId);
    if (!binding) {
      return null;
    }
    this.bindings.delete(connectionId);
    const consultation = this.consultations.get(binding.consultationId);
    if (!consultation) {
      return null;
    }

    let peerConnectionId: string | null;
    if (binding.role === 'doctor') {
      consultation.doctorConnectionId = null;
      peerConnectionId = consultation.patient?.connectionId ?? null;
    } else {
      const seat = consultation.patient;
      if (seat) {
        seat.connectionId = null;
        seat.reservedUntil = this.clock.now() + PATIENT_SEAT_RESERVATION_MS;
      }
      peerConnectionId = consultation.doctorConnectionId;
    }
    if (!this.isConnected(consultation)) {
      consultation.emptySince = this.clock.now();
    }
    return {
      consultationId: binding.consultationId,
      role: binding.role,
      peerConnectionId,
    };
  }

  private waitingPatientFor(
    consultationId: string,
    connectionId: string,
  ):
    | {
        ok: true;
        consultation: Consultation;
        seat: PatientSeat;
        patientConnectionId: string;
      }
    | { ok: false; error: StoreError } {
    this.purge();
    const consultation = this.consultations.get(consultationId);
    if (!consultation) {
      return { ok: false, error: 'not-found' };
    }
    const seat = consultation.patient;
    if (
      consultation.doctorConnectionId !== connectionId ||
      seat === null ||
      seat.status !== 'waiting' ||
      seat.connectionId === null
    ) {
      return { ok: false, error: 'forbidden' };
    }
    return {
      ok: true,
      consultation,
      seat,
      patientConnectionId: seat.connectionId,
    };
  }

  private markConnected(consultation: Consultation): void {
    consultation.used = true;
    consultation.emptySince = null;
  }

  private isConnected(consultation: Consultation): boolean {
    return (
      consultation.doctorConnectionId !== null ||
      (consultation.patient?.connectionId ?? null) !== null
    );
  }

  private idleSince(consultation: Consultation): number {
    return consultation.emptySince ?? consultation.createdAt;
  }

  /** Drops expired seat reservations and expired idle consultations. */
  private purge(): void {
    const now = this.clock.now();
    for (const [id, consultation] of this.consultations) {
      const seat = consultation.patient;
      if (
        seat !== null &&
        seat.connectionId === null &&
        seat.reservedUntil !== null &&
        now >= seat.reservedUntil
      ) {
        consultation.patient = null;
      }
      if (this.isConnected(consultation)) {
        continue;
      }
      const expired = consultation.used
        ? consultation.emptySince !== null &&
          now - consultation.emptySince >= EMPTY_CONSULTATION_TTL_MS
        : now - consultation.createdAt >= UNUSED_CONSULTATION_TTL_MS;
      if (expired) {
        this.consultations.delete(id);
      }
    }
  }

  /** Discards the idle consultation that has been idle the longest. */
  private evictIdle(): boolean {
    let oldest: Consultation | null = null;
    for (const consultation of this.consultations.values()) {
      if (this.isConnected(consultation)) {
        continue;
      }
      if (
        oldest === null ||
        this.idleSince(consultation) < this.idleSince(oldest)
      ) {
        oldest = consultation;
      }
    }
    if (oldest === null) {
      return false;
    }
    this.consultations.delete(oldest.id);
    return true;
  }
}
