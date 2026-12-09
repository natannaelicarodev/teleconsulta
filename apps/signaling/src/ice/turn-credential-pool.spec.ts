import type { IceServer } from '@teleconsulta/contracts';
import type { Clock } from '../rooms/consultation-store';
import {
  TurnCredentialsError,
  type MeteredClient,
  type MeteredCredential,
} from './metered-turn';
import {
  FAILURE_BACKOFF_MS,
  MAX_CREATIONS_PER_HOUR,
  TurnCredentialPool,
  type PoolLogger,
} from './turn-credential-pool';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TTL = 4 * HOUR;

class FakeClock implements Clock {
  time = 1_800_000_000_000;
  now(): number {
    return this.time;
  }
  advance(ms: number): void {
    this.time += ms;
  }
}

class FakeClient implements MeteredClient {
  created = 0;
  listCalls = 0;
  iceCalls = 0;
  removed: string[] = [];
  listed: MeteredCredential[] = [];
  listFail: Error | null = null;
  createFail: Error | null = null;
  iceFail: Error | null = null;
  removeFail: Error | null = null;
  /** When set, create() waits for it (single-flight tests). */
  gate: Promise<void> | null = null;

  async create(expiresAtMs: number): Promise<MeteredCredential> {
    this.created++;
    if (this.gate) {
      await this.gate;
    }
    if (this.createFail) {
      throw this.createFail;
    }
    const n = this.created;
    return {
      username: `user-${n}`,
      password: `pass-${n}`,
      apiKey: `key-${n}`,
      expiresAtMs,
    };
  }

  async list(): Promise<MeteredCredential[]> {
    this.listCalls++;
    if (this.listFail) {
      throw this.listFail;
    }
    return this.listed;
  }

  async iceServers(credential: MeteredCredential): Promise<IceServer[]> {
    this.iceCalls++;
    if (this.iceFail) {
      throw this.iceFail;
    }
    return [
      {
        urls: ['turn:relay.example.net:80'],
        username: credential.username,
        credential: credential.password,
      },
    ];
  }

  async remove(username: string): Promise<void> {
    this.removed.push(username);
    if (this.removeFail) {
      throw this.removeFail;
    }
  }
}

class FakeLogger implements PoolLogger {
  lines: Array<{ details: { reason: string }; message: string }> = [];
  warn(details: { reason: string }, message: string): void {
    this.lines.push({ details, message });
  }
}

function setup() {
  const clock = new FakeClock();
  const client = new FakeClient();
  const log = new FakeLogger();
  const pool = new TurnCredentialPool(client, clock, log);
  return { clock, client, log, pool };
}

function usernameOf(servers: IceServer[]): string | undefined {
  return servers[0]?.username;
}

async function reason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof TurnCredentialsError) {
      return error.reason;
    }
    throw error;
  }
  throw new Error('expected a TurnCredentialsError');
}

/** Lets background work (rotation) settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('TurnCredentialPool', () => {
  it('creates on first use, delivers it cold, then warm, and reuses it', async () => {
    const { pool, clock, client } = setup();

    const first = await pool.get();
    expect(first.warming).toBe(true);
    expect(usernameOf(first.iceServers)).toBe('user-1');
    expect(client.listCalls).toBe(1);
    expect(client.created).toBe(1);

    clock.advance(2 * MINUTE);
    const later = await pool.get();
    expect(later.warming).toBe(false);
    expect(usernameOf(later.iceServers)).toBe('user-1');
    expect(client.created).toBe(1);
    expect(client.listCalls).toBe(1);
  });

  it('after a restart, reuses the newest of our credentials with 2 h or more left', async () => {
    const { pool, clock, client } = setup();
    const now = clock.now();
    client.listed = [
      {
        username: 'old',
        password: 'p',
        apiKey: 'k',
        expiresAtMs: now + 2 * HOUR - 1,
      },
      {
        username: 'good',
        password: 'p',
        apiKey: 'k',
        expiresAtMs: now + 3 * HOUR,
      },
      {
        username: 'newest',
        password: 'p',
        apiKey: 'k',
        expiresAtMs: now + 3 * HOUR + MINUTE,
      },
    ];

    const delivery = await pool.get();

    expect(usernameOf(delivery.iceServers)).toBe('newest');
    // Created 59 min ago: warm.
    expect(delivery.warming).toBe(false);
    expect(client.created).toBe(0);
  });

  it('a reused credential younger than 2 min is delivered as warming', async () => {
    const { pool, clock, client } = setup();
    client.listed = [
      {
        username: 'fresh',
        password: 'p',
        apiKey: 'k',
        expiresAtMs: clock.now() + TTL - MINUTE,
      },
    ];
    const delivery = await pool.get();
    expect(usernameOf(delivery.iceServers)).toBe('fresh');
    expect(delivery.warming).toBe(true);
  });

  it('creates when nothing on the list can be reused', async () => {
    const { pool, clock, client } = setup();
    client.listed = [
      {
        username: 'short',
        password: 'p',
        apiKey: 'k',
        expiresAtMs: clock.now() + HOUR,
      },
    ];
    expect(usernameOf((await pool.get()).iceServers)).toBe('user-1');
  });

  it('creates when the list is refused (free plan), logging only the reason', async () => {
    const { pool, client, log } = setup();
    client.listFail = new TurnCredentialsError('http-status');
    expect(usernameOf((await pool.get()).iceServers)).toBe('user-1');
    expect(log.lines).toEqual([
      {
        details: { reason: 'http-status' },
        message: 'turn-credential-list-failed',
      },
    ]);
  });

  it('rotates: next one in the background at 1 h 50, delivered once warm', async () => {
    const { pool, clock, client } = setup();
    await pool.get();

    clock.advance(110 * MINUTE);
    const before = await pool.get();
    expect(usernameOf(before.iceServers)).toBe('user-1');
    await settle();
    expect(client.created).toBe(2);

    clock.advance(MINUTE);
    expect(usernameOf((await pool.get()).iceServers)).toBe('user-1');

    clock.advance(MINUTE);
    const after = await pool.get();
    expect(usernameOf(after.iceServers)).toBe('user-2');
    expect(after.warming).toBe(false);
    expect(client.created).toBe(2);
  });

  it('never delivers a credential with less than 2 h left', async () => {
    const { pool, clock, client } = setup();
    await pool.get();
    client.createFail = new TurnCredentialsError('network');

    // 1 h 58: the next one failed in the background; the current still has
    // 2 h 2 min left and is delivered.
    clock.advance(118 * MINUTE);
    expect(usernameOf((await pool.get()).iceServers)).toBe('user-1');
    await settle();

    // 2 h + 1 s: the current is out; with no next, no TURN at all.
    clock.advance(2 * MINUTE + 1_000);
    expect(await reason(pool.get())).toBe('network');

    client.createFail = null;
    clock.advance(FAILURE_BACKOFF_MS);
    const delivery = await pool.get();
    expect(usernameOf(delivery.iceServers)).not.toBe('user-1');
    expect(delivery.warming).toBe(true);
  });

  it('drops an expired credential and creates a new one', async () => {
    const { pool, clock, client } = setup();
    await pool.get();
    clock.advance(TTL + MINUTE);
    expect(usernameOf((await pool.get()).iceServers)).toBe('user-2');
    expect(client.created).toBe(2);
  });

  it('single-flight: concurrent requests wait for one creation', async () => {
    const { pool, client } = setup();
    let open: () => void = () => undefined;
    client.gate = new Promise((resolve) => {
      open = resolve;
    });
    const requests = [pool.get(), pool.get(), pool.warmUp(), pool.get()];
    await settle();
    open();
    const results = await Promise.all(requests);
    expect(client.created).toBe(1);
    expect(client.listCalls).toBe(1);
    expect(results.filter(Boolean)).toHaveLength(3);
  });

  it('waits 1 min after a failure before asking Metered again', async () => {
    const { pool, clock, client } = setup();
    client.createFail = new TurnCredentialsError('timeout');
    expect(await reason(pool.get())).toBe('timeout');
    expect(await reason(pool.get())).toBe('timeout');
    clock.advance(FAILURE_BACKOFF_MS - 1);
    expect(await reason(pool.get())).toBe('timeout');
    expect(client.created).toBe(1);

    client.createFail = null;
    clock.advance(1);
    await pool.get();
    expect(client.created).toBe(2);
  });

  it(`creates at most ${MAX_CREATIONS_PER_HOUR} credentials per hour`, async () => {
    const { pool, clock, client } = setup();
    client.createFail = new TurnCredentialsError('http-status');
    for (let i = 0; i < MAX_CREATIONS_PER_HOUR; i++) {
      expect(await reason(pool.get())).toBe('http-status');
      clock.advance(FAILURE_BACKOFF_MS);
    }
    expect(await reason(pool.get())).toBe('creation-limit');
    expect(client.created).toBe(MAX_CREATIONS_PER_HOUR);

    client.createFail = null;
    clock.advance(HOUR);
    await pool.get();
    expect(client.created).toBe(MAX_CREATIONS_PER_HOUR + 1);
  });

  it('a new process (restart) reuses through the list instead of creating', async () => {
    const first = setup();
    await first.pool.get();
    const created = await first.client.create(first.clock.now() + TTL);

    const restarted = new FakeClient();
    restarted.listed = [created];
    const pool = new TurnCredentialPool(
      restarted,
      first.clock,
      new FakeLogger(),
    );
    first.clock.advance(5 * MINUTE);
    const delivery = await pool.get();
    expect(usernameOf(delivery.iceServers)).toBe(created.username);
    expect(restarted.created).toBe(0);
  });

  describe('partial creation', () => {
    it('keeps the credential when reading its ICE servers fails, and retries only that', async () => {
      const { pool, clock, client } = setup();
      client.iceFail = new TurnCredentialsError('network');
      expect(await reason(pool.get())).toBe('network');
      expect(client.created).toBe(1);
      expect(client.removed).toEqual([]);

      client.iceFail = null;
      clock.advance(FAILURE_BACKOFF_MS);
      expect(usernameOf((await pool.get()).iceServers)).toBe('user-1');
      expect(client.created).toBe(1);
    });

    it('deletes the credential when its ICE servers are invalid', async () => {
      const { pool, clock, client } = setup();
      client.iceFail = new TurnCredentialsError('invalid-response');
      expect(await reason(pool.get())).toBe('invalid-response');
      expect(client.removed).toEqual(['user-1']);

      client.iceFail = null;
      clock.advance(FAILURE_BACKOFF_MS);
      expect(usernameOf((await pool.get()).iceServers)).toBe('user-2');
    });

    it('a failed delete is only logged', async () => {
      const { pool, client, log } = setup();
      client.iceFail = new TurnCredentialsError('no-turn-urls');
      client.removeFail = new TurnCredentialsError('timeout');
      expect(await reason(pool.get())).toBe('no-turn-urls');
      expect(log.lines).toContainEqual({
        details: { reason: 'timeout' },
        message: 'turn-credential-delete-failed',
      });
    });
  });

  describe('warmUp', () => {
    it('prepares a credential, then does nothing while it is fresh', async () => {
      const { pool, client } = setup();
      await pool.warmUp();
      await pool.warmUp();
      expect(client.created).toBe(1);
      expect(client.iceCalls).toBe(1);
    });

    it('never rejects: a failure is logged with its reason only', async () => {
      const { pool, client, log } = setup();
      client.createFail = new Error(
        'https://app.metered.live/api/v1/turn/credential?secretKey=metered-secret',
      );
      await expect(pool.warmUp()).resolves.toBeUndefined();
      expect(log.lines).toEqual([
        {
          details: { reason: 'unexpected' },
          message: 'turn-credential-warmup-failed',
        },
      ]);
      expect(JSON.stringify(log.lines)).not.toContain('metered-secret');
    });
  });
});
