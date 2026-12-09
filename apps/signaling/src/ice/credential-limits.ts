import type { Clock } from '../rooms/consultation-store';

/** TURN deliveries per consultation per minute (decision D1). */
export const PER_CONSULTATION_LIMIT = 10;
export const PER_CONSULTATION_WINDOW_MS = 60_000;
/** TURN deliveries per hour for the whole server (decision D1). */
export const GLOBAL_LIMIT = 30;
export const GLOBAL_WINDOW_MS = 60 * 60_000;

export type LimitResult =
  { ok: true } | { ok: false; retryAfterSeconds: number };

/**
 * Sliding-window limits on how many times the TURN credential is handed
 * out: 10 per minute per consultation and 30 per hour in total. Keeps a
 * script with a valid admitted consultation from spreading the shared
 * credential and burning the 500 MB monthly TURN allowance (ADR 0011).
 * In memory, like the consultations (ADR 0009): a restart resets it.
 */
export class CredentialLimits {
  private readonly perConsultation = new Map<string, number[]>();
  private global: number[] = [];

  constructor(
    private readonly clock: Clock,
    private readonly limits = {
      perConsultation: PER_CONSULTATION_LIMIT,
      perConsultationWindowMs: PER_CONSULTATION_WINDOW_MS,
      global: GLOBAL_LIMIT,
      globalWindowMs: GLOBAL_WINDOW_MS,
    },
  ) {}

  /** Counts one credential if both limits allow it. */
  take(consultationId: string): LimitResult {
    const now = this.clock.now();
    this.global = this.global.filter(
      (at) => now - at < this.limits.globalWindowMs,
    );
    for (const [id, times] of this.perConsultation) {
      const recent = times.filter(
        (at) => now - at < this.limits.perConsultationWindowMs,
      );
      if (recent.length === 0) {
        this.perConsultation.delete(id);
      } else {
        this.perConsultation.set(id, recent);
      }
    }

    const mine = this.perConsultation.get(consultationId) ?? [];
    if (mine.length >= this.limits.perConsultation) {
      return {
        ok: false,
        retryAfterSeconds: secondsUntil(
          (mine[0] ?? now) + this.limits.perConsultationWindowMs,
          now,
        ),
      };
    }
    if (this.global.length >= this.limits.global) {
      return {
        ok: false,
        retryAfterSeconds: secondsUntil(
          (this.global[0] ?? now) + this.limits.globalWindowMs,
          now,
        ),
      };
    }
    this.perConsultation.set(consultationId, [...mine, now]);
    this.global.push(now);
    return { ok: true };
  }
}

function secondsUntil(at: number, now: number): number {
  return Math.max(1, Math.ceil((at - now) / 1_000));
}
