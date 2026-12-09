import type { IceServer } from '@teleconsulta/contracts';
import type { Clock } from '../rooms/consultation-store';
import {
  TURN_CREDENTIAL_TTL_SECONDS,
  TurnCredentialsError,
  type MeteredClient,
  type MeteredCredential,
} from './metered-turn';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TTL_MS = TURN_CREDENTIAL_TTL_SECONDS * 1_000;

/** Never delivered with less than this left: the expiry drops calls. */
export const MIN_REMAINING_MS = 2 * HOUR;
/** Past this age the next credential is created in the background. */
export const REFRESH_AGE_MS = 110 * MINUTE;
/** Metered: "Allow up to 2 minutes for a new credential to propagate". */
export const WARM_AGE_MS = 2 * MINUTE;
/** After a failure, no new request to Metered for this long. */
export const FAILURE_BACKOFF_MS = MINUTE;
/** Creations per hour, per process (does not survive a restart). */
export const MAX_CREATIONS_PER_HOUR = 6;

/** Only the reason: never the error, its cause or its stack. */
export interface PoolLogger {
  warn(details: { reason: string }, message: string): void;
}

export interface Delivery {
  /** TURN entries only; the route adds our STUN. */
  iceServers: IceServer[];
  /** Less than 2 min old: TURN may still fail (ADR 0011). */
  warming: boolean;
}

interface Entry {
  credential: MeteredCredential;
  /** null until fetched (a creation can succeed and the fetch fail). */
  iceServers: IceServer[] | null;
}

function reasonOf(error: unknown): string {
  return error instanceof TurnCredentialsError ? error.reason : 'unexpected';
}

/**
 * One TURN credential shared by every call, rotated lazily (ADR 0011).
 * No timers: the server sleeps on Railway, so all work happens in answer
 * to requests (GET /ice-servers, POST /consultations). One operation with
 * Metered at a time; concurrent callers wait for the same one.
 */
export class TurnCredentialPool {
  private entries: Entry[] = [];
  /** Reuse from Metered's list is tried once per process. */
  private listed = false;
  private inflight: Promise<void> | null = null;
  private retryAt = 0;
  private lastFailure: TurnCredentialsError | null = null;
  private creations: number[] = [];

  constructor(
    private readonly client: MeteredClient,
    private readonly clock: Clock,
    private readonly log: PoolLogger,
  ) {}

  /** Credentials for a call, or TurnCredentialsError. */
  async get(): Promise<Delivery> {
    this.prune();
    const ready = this.choose();
    if (ready && !this.needsWork()) {
      return ready;
    }
    const work = this.start();
    if (ready) {
      // Rotation happens behind the delivery of the current credential.
      work?.catch((error: unknown) => {
        this.log.warn(
          { reason: reasonOf(error) },
          'turn-credential-refresh-failed',
        );
      });
      return ready;
    }
    if (work === null) {
      throw this.lastFailure ?? new TurnCredentialsError('backoff');
    }
    await work;
    this.prune();
    const chosen = this.choose();
    if (!chosen) {
      throw new TurnCredentialsError('no-turn-urls');
    }
    return chosen;
  }

  /**
   * Prepares a credential ahead of the call (POST /consultations). Never
   * rejects: a failure is logged with its reason only.
   */
  async warmUp(): Promise<void> {
    this.prune();
    if (!this.needsWork()) {
      return;
    }
    try {
      await this.start();
    } catch (error) {
      this.log.warn(
        { reason: reasonOf(error) },
        'turn-credential-warmup-failed',
      );
    }
  }

  private age(entry: Entry): number {
    return this.clock.now() - (entry.credential.expiresAtMs - TTL_MS);
  }

  private remaining(entry: Entry): number {
    return entry.credential.expiresAtMs - this.clock.now();
  }

  /** Drops what can never be delivered again; it still works until expiry. */
  private prune(): void {
    this.entries = this.entries.filter(
      (entry) => this.remaining(entry) >= MIN_REMAINING_MS,
    );
  }

  /** The warm credential that expires last; a cold one only if no warm. */
  private choose(): Delivery | null {
    const deliverable = this.entries
      .filter((entry) => entry.iceServers !== null)
      .sort((a, b) => b.credential.expiresAtMs - a.credential.expiresAtMs);
    const warm = deliverable.find((entry) => this.age(entry) >= WARM_AGE_MS);
    const entry = warm ?? deliverable[0];
    if (!entry || entry.iceServers === null) {
      return null;
    }
    return {
      iceServers: entry.iceServers,
      warming: this.age(entry) < WARM_AGE_MS,
    };
  }

  private needsWork(): boolean {
    const hasFresh = this.entries.some(
      (entry) => this.age(entry) < REFRESH_AGE_MS,
    );
    const missingServers = this.entries.some(
      (entry) => entry.iceServers === null,
    );
    return !hasFresh || missingServers;
  }

  /** The running operation, a new one, or null during the backoff. */
  private start(): Promise<void> | null {
    if (this.inflight) {
      return this.inflight;
    }
    if (this.clock.now() < this.retryAt) {
      return null;
    }
    this.inflight = this.run()
      .catch((error: unknown) => {
        this.retryAt = this.clock.now() + FAILURE_BACKOFF_MS;
        this.lastFailure =
          error instanceof TurnCredentialsError
            ? error
            : new TurnCredentialsError('unexpected');
        throw this.lastFailure;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  private async run(): Promise<void> {
    // A credential created earlier whose ICE servers could not be read.
    for (const entry of this.entries) {
      if (entry.iceServers === null) {
        await this.fetchServers(entry);
      }
    }
    this.prune();
    if (this.entries.some((entry) => this.age(entry) < REFRESH_AGE_MS)) {
      return;
    }
    if (!this.listed) {
      this.listed = true;
      const reused = await this.reuseFromList();
      if (reused) {
        return;
      }
    }
    await this.create();
  }

  /** After a restart: the newest of our credentials with 2 h or more left. */
  private async reuseFromList(): Promise<boolean> {
    let found: MeteredCredential[];
    try {
      found = await this.client.list();
    } catch (error) {
      // Metered may refuse the list on the free plan: creating still works.
      this.log.warn({ reason: reasonOf(error) }, 'turn-credential-list-failed');
      return false;
    }
    const now = this.clock.now();
    const best = found
      .filter((credential) => credential.expiresAtMs - now >= MIN_REMAINING_MS)
      .sort((a, b) => b.expiresAtMs - a.expiresAtMs)[0];
    if (!best) {
      return false;
    }
    const entry: Entry = { credential: best, iceServers: null };
    this.entries.push(entry);
    await this.fetchServers(entry);
    return true;
  }

  private async create(): Promise<void> {
    const now = this.clock.now();
    this.creations = this.creations.filter((at) => now - at < HOUR);
    if (this.creations.length >= MAX_CREATIONS_PER_HOUR) {
      throw new TurnCredentialsError('creation-limit');
    }
    this.creations.push(now);
    const credential = await this.client.create(now + TTL_MS);
    const entry: Entry = { credential, iceServers: null };
    this.entries.push(entry);
    await this.fetchServers(entry);
  }

  /**
   * On a network failure the credential is kept and only the fetch is
   * retried later. An invalid answer means the credential is useless:
   * it is deleted (a failed delete is only logged).
   */
  private async fetchServers(entry: Entry): Promise<void> {
    try {
      entry.iceServers = await this.client.iceServers(entry.credential);
    } catch (error) {
      const reason = reasonOf(error);
      if (reason === 'invalid-response' || reason === 'no-turn-urls') {
        this.entries = this.entries.filter((other) => other !== entry);
        await this.client
          .remove(entry.credential.username)
          .catch((removeError: unknown) => {
            this.log.warn(
              { reason: reasonOf(removeError) },
              'turn-credential-delete-failed',
            );
          });
      }
      throw error;
    }
  }
}
