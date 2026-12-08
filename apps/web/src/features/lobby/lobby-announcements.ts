import type { SignalingConnection } from '@teleconsulta/call-machine';
import type { ServerWakeupStatus } from '@/features/server-wakeup/useServerWakeup';

/**
 * What the polite live region says on each screen (docs/plano-etapa-2.md,
 * "aria-live"). Pure functions of the previous and the next view, used with
 * useAnnouncement: null keeps the current text, '' clears it.
 */

export interface DoctorView {
  wake: ServerWakeupStatus;
  state: string;
  connection: SignalingConnection;
  patientStatus: 'none' | 'waiting' | 'admitted';
  patientName: string;
  pendingDecision: 'admit' | 'deny' | null;
}

export interface PatientView {
  wake: ServerWakeupStatus;
  state: string;
  connection: SignalingConnection;
  joined: boolean;
}

export const viewKey = (view: DoctorView | PatientView | HomeView): string =>
  JSON.stringify(view);

const WAKING = 'Acordando o servidor';
const RECONNECTING = 'Conexão perdida, tentando reconectar';

/** Announcements both screens share; null when none applies. */
function describeCommon(
  previous: { wake: ServerWakeupStatus; connection: SignalingConnection },
  next: { wake: ServerWakeupStatus; connection: SignalingConnection },
): string | null {
  if (next.wake === 'waking' && previous.wake !== 'waking') {
    return WAKING;
  }
  if (
    next.connection === 'reconnecting' &&
    previous.connection !== 'reconnecting'
  ) {
    return RECONNECTING;
  }
  return null;
}

/** The connection came back: clear, so the next drop is announced again. */
function reconnected(
  previous: { connection: SignalingConnection },
  next: { connection: SignalingConnection },
): boolean {
  return (
    previous.connection === 'reconnecting' && next.connection === 'connected'
  );
}

export function describeDoctorChange(
  previous: DoctorView,
  next: DoctorView,
): string | null {
  const common = describeCommon(previous, next);
  if (common !== null) {
    return common;
  }
  if (next.state === 'connecting' && previous.state !== 'connecting') {
    return 'Paciente admitido';
  }
  if (
    next.patientStatus === 'waiting' &&
    previous.patientStatus !== 'waiting'
  ) {
    return `Paciente ${next.patientName} entrou na sala de espera`;
  }
  if (previous.patientStatus === 'waiting' && next.patientStatus === 'none') {
    return previous.pendingDecision === 'deny'
      ? 'Entrada do paciente recusada'
      : 'Paciente saiu da sala de espera';
  }
  return reconnected(previous, next) ? '' : null;
}

export function describePatientChange(
  previous: PatientView,
  next: PatientView,
): string | null {
  const common = describeCommon(previous, next);
  if (common !== null) {
    return common;
  }
  if (next.state === 'connecting' && previous.state !== 'connecting') {
    return 'O médico admitiu você';
  }
  if (next.state === 'denied' && previous.state !== 'denied') {
    return 'O médico recusou a entrada';
  }
  if (next.state === 'lobby' && next.joined && !previous.joined) {
    return 'Você está na sala de espera';
  }
  return reconnected(previous, next) ? '' : null;
}

export interface HomeView {
  wake: ServerWakeupStatus;
}

export function describeHomeChange(
  previous: HomeView,
  next: HomeView,
): string | null {
  return next.wake === 'waking' && previous.wake !== 'waking' ? WAKING : null;
}
