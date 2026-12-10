import {
  FALLBACK_ICE_SERVERS,
  ICE_SERVERS_TIMEOUT_MS,
  fetchIceServers,
} from './ice-servers.js';

const BASE_URL = 'http://signaling.test';
const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const CREDENTIAL = 'c'.repeat(43);

const TURN = {
  urls: ['turn:relay.example.com:3478'],
  username: 'user',
  credential: 'secret',
};

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function fakeFetch(answer: (init: RequestInit) => Promise<Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = init ?? {};
      calls.push({ url: String(input), init: request });
      return answer(request);
    },
  );
  return { calls, fetch: fetchImpl as unknown as typeof fetch };
}

/** Never answers; rejects like fetch when its signal aborts. */
const hanging = (init: RequestInit) =>
  new Promise<Response>((_, reject) => {
    init.signal?.addEventListener('abort', () =>
      reject(new DOMException('aborted', 'AbortError')),
    );
  });

afterEach(() => {
  vi.useRealTimers();
});

describe('fetchIceServers', () => {
  it('asks with the credential in the Authorization header, never in the URL', async () => {
    const { calls, fetch } = fakeFetch(async () =>
      json(200, { iceServers: [TURN] }),
    );
    const result = await fetchIceServers(
      BASE_URL,
      CONSULTATION_ID,
      CREDENTIAL,
      {
        fetch,
      },
    );

    expect(result).toEqual({ ok: true, iceServers: [TURN] });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      `${BASE_URL}/ice-servers?consultationId=${CONSULTATION_ID}`,
    );
    expect(calls[0]?.url).not.toContain(CREDENTIAL);
    expect(calls[0]?.init.headers).toEqual({
      Authorization: `Bearer ${CREDENTIAL}`,
    });
    expect(calls[0]?.init.cache).toBe('no-store');
  });

  it('keeps an empty list: without TURN, local candidates still connect', async () => {
    const { fetch } = fakeFetch(async () => json(200, { iceServers: [] }));
    await expect(
      fetchIceServers(BASE_URL, CONSULTATION_ID, CREDENTIAL, { fetch }),
    ).resolves.toEqual({ ok: true, iceServers: [] });
  });

  it.each([401, 403, 404, 429, 500])(
    'falls back to STUN on HTTP %i',
    async (status) => {
      const { fetch } = fakeFetch(async () => json(status, { error: 'x' }));
      await expect(
        fetchIceServers(BASE_URL, CONSULTATION_ID, CREDENTIAL, { fetch }),
      ).resolves.toEqual({
        ok: false,
        iceServers: FALLBACK_ICE_SERVERS,
        reason: `http-${status}`,
      });
    },
  );

  it.each([
    ['a body that is not JSON', () => new Response('<html>', { status: 200 })],
    ['a body of the wrong shape', () => json(200, { servers: [] })],
    [
      'a server URL that is not STUN or TURN',
      () => json(200, { iceServers: [{ urls: 'http://evil.test' }] }),
    ],
  ])('falls back to STUN on %s', async (_, response) => {
    const { fetch } = fakeFetch(async () => response());
    await expect(
      fetchIceServers(BASE_URL, CONSULTATION_ID, CREDENTIAL, { fetch }),
    ).resolves.toEqual({
      ok: false,
      iceServers: FALLBACK_ICE_SERVERS,
      reason: 'invalid-response',
    });
  });

  it('falls back to STUN when the network fails', async () => {
    const { fetch } = fakeFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(
      fetchIceServers(BASE_URL, CONSULTATION_ID, CREDENTIAL, { fetch }),
    ).resolves.toMatchObject({ ok: false, reason: 'network' });
  });

  it('gives up after its own timeout, so a stuck server does not hold the call', async () => {
    vi.useFakeTimers();
    const { fetch } = fakeFetch(hanging);
    const result = fetchIceServers(BASE_URL, CONSULTATION_ID, CREDENTIAL, {
      fetch,
    });
    await vi.advanceTimersByTimeAsync(ICE_SERVERS_TIMEOUT_MS - 1);
    let settled = false;
    void result.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({
      ok: false,
      iceServers: FALLBACK_ICE_SERVERS,
      reason: 'timeout',
    });
  });

  it('stops when the caller aborts', async () => {
    const { fetch } = fakeFetch(hanging);
    const abort = new AbortController();
    const result = fetchIceServers(BASE_URL, CONSULTATION_ID, CREDENTIAL, {
      fetch,
      signal: abort.signal,
    });
    abort.abort();
    await expect(result).resolves.toMatchObject({
      ok: false,
      reason: 'aborted',
    });
  });

  it('never puts the credential in the fallback reason', async () => {
    const { fetch } = fakeFetch(async () => {
      throw new TypeError(`failed for ${CREDENTIAL}`);
    });
    const result = await fetchIceServers(
      BASE_URL,
      CONSULTATION_ID,
      CREDENTIAL,
      {
        fetch,
      },
    );
    expect(JSON.stringify(result)).not.toContain(CREDENTIAL);
  });
});
