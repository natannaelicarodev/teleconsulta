import {
  createCloudflareTurn,
  filterIceServers,
  parseIceUrl,
  TURN_CREDENTIAL_TTL_SECONDS,
  TurnCredentialsError,
} from './cloudflare-turn';

const CONFIG = { keyId: 'key-id_1', apiToken: 'api-token-secret' };

/** Cloudflare's documented generate-ice-servers response. */
const CLOUDFLARE_BODY = {
  iceServers: [
    {
      urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:443'],
    },
    {
      urls: [
        'turn:turn.cloudflare.com:3478?transport=udp',
        'turn:turn.cloudflare.com:3478?transport=tcp',
        'turns:turn.cloudflare.com:5349?transport=tcp',
        'turn:turn.cloudflare.com:443?transport=udp',
        'turn:turn.cloudflare.com:80?transport=tcp',
        'turns:turn.cloudflare.com:443?transport=tcp',
      ],
      username: 'generated-user',
      credential: 'generated-credential',
    },
  ],
};

function fakeFetch(
  response: (init: RequestInit | undefined) => Promise<Response> | Response,
) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetchImpl = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return response(init);
    },
  );
  return { calls, fetch: fetchImpl as unknown as typeof fetch };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

async function failure(promise: Promise<unknown>): Promise<string> {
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

describe('createCloudflareTurn', () => {
  it('asks Cloudflare for 2 h credentials and keeps 4 URLs', async () => {
    const { calls, fetch } = fakeFetch(() => json(201, CLOUDFLARE_BODY));
    const turn = createCloudflareTurn({ config: CONFIG, fetch });

    const servers = await turn.generate();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://rtc.live.cloudflare.com/v1/turn/keys/key-id_1/credentials/generate-ice-servers',
    );
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.headers).toMatchObject({
      Authorization: 'Bearer api-token-secret',
    });
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      ttl: TURN_CREDENTIAL_TTL_SECONDS,
    });
    expect(TURN_CREDENTIAL_TTL_SECONDS).toBe(7_200);
    expect(servers).toEqual([
      { urls: ['stun:stun.cloudflare.com:3478'] },
      {
        urls: [
          'turn:turn.cloudflare.com:3478?transport=udp',
          'turn:turn.cloudflare.com:3478?transport=tcp',
          'turns:turn.cloudflare.com:443?transport=tcp',
        ],
        username: 'generated-user',
        credential: 'generated-credential',
      },
    ]);
  });

  it('fails on an unexpected status', async () => {
    const { fetch } = fakeFetch(() => json(401, { error: 'unauthorized' }));
    expect(
      await failure(createCloudflareTurn({ config: CONFIG, fetch }).generate()),
    ).toBe('http-status');
  });

  it('fails on a body that is not JSON or not the expected shape', async () => {
    const notJson = fakeFetch(() => new Response('<html>', { status: 201 }));
    expect(
      await failure(
        createCloudflareTurn({
          config: CONFIG,
          fetch: notJson.fetch,
        }).generate(),
      ),
    ).toBe('invalid-response');
    const wrongShape = fakeFetch(() => json(201, { iceServers: 'nope' }));
    expect(
      await failure(
        createCloudflareTurn({
          config: CONFIG,
          fetch: wrongShape.fetch,
        }).generate(),
      ),
    ).toBe('invalid-response');
  });

  it('fails when no TURN URL survives the filter (Cloudflare changed its URLs)', async () => {
    const { fetch } = fakeFetch(() =>
      json(201, {
        iceServers: [
          { urls: ['stun:stun.cloudflare.com:3478'] },
          {
            urls: ['turn:turn.cloudflare.com:9999?transport=udp'],
            username: 'u',
            credential: 'c',
          },
        ],
      }),
    );
    expect(
      await failure(createCloudflareTurn({ config: CONFIG, fetch }).generate()),
    ).toBe('no-turn-urls');
  });

  it('aborts the request when Cloudflare does not answer in time', async () => {
    // Never answers on its own: only the request's AbortSignal ends it, so
    // the test fails if createCloudflareTurn stops passing a timeout signal.
    const { calls, fetch } = fakeFetch(
      (init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            return;
          }
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          });
        }),
    );
    const outcome = failure(
      createCloudflareTurn({ config: CONFIG, fetch, timeoutMs: 20 }).generate(),
    );
    let guard: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      outcome,
      new Promise<string>((resolve) => {
        guard = setTimeout(() => resolve('still waiting'), 1_000);
      }),
    ]);
    clearTimeout(guard);
    expect(result).toBe('timeout');
    expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('a network error is reported without the token', async () => {
    const { fetch } = fakeFetch(() => {
      throw new TypeError(`fetch failed for ${CONFIG.apiToken}`);
    });
    const error: unknown = await createCloudflareTurn({ config: CONFIG, fetch })
      .generate()
      .then(
        () => null,
        (reason: unknown) => reason,
      );
    expect(error).toBeInstanceOf(TurnCredentialsError);
    expect((error as TurnCredentialsError).reason).toBe('network');
    expect((error as TurnCredentialsError).message).not.toContain(
      CONFIG.apiToken,
    );
  });
});

describe('parseIceUrl', () => {
  it.each([
    [
      'stun:stun.cloudflare.com:3478',
      { scheme: 'stun', port: 3478, transport: 'udp' },
    ],
    ['stun:stun.example.com', { scheme: 'stun', port: 3478, transport: 'udp' }],
    [
      'turn:t.example.com:443?transport=udp',
      { scheme: 'turn', port: 443, transport: 'udp' },
    ],
    ['turn:t.example.com', { scheme: 'turn', port: 3478, transport: 'udp' }],
    ['turns:t.example.com', { scheme: 'turns', port: 5349, transport: 'tcp' }],
  ])('%s', (url, expected) => {
    expect(parseIceUrl(url)).toEqual(expected);
  });

  it.each(['https://t.example.com', 'stun:host:3478?transport=tcp', 'turn:'])(
    'refuses %s',
    (url) => {
      expect(parseIceUrl(url)).toBeNull();
    },
  );
});

describe('filterIceServers', () => {
  it('chooses by rule, so another host name still works', () => {
    const servers = filterIceServers([
      {
        urls: [
          'turns:relay.example.net:443?transport=tcp',
          'turn:relay.example.net:3478?transport=udp',
        ],
        username: 'u',
        credential: 'c',
      },
      { urls: 'stun:stun.example.net:3478' },
    ]);
    expect(servers).toEqual([
      { urls: ['stun:stun.example.net:3478'] },
      {
        urls: [
          'turn:relay.example.net:3478?transport=udp',
          'turns:relay.example.net:443?transport=tcp',
        ],
        username: 'u',
        credential: 'c',
      },
    ]);
  });

  it('drops TURN URLs without credentials and keeps at most one of each kind', () => {
    const servers = filterIceServers([
      { urls: ['turn:a.example.com:3478?transport=udp'] },
      {
        urls: [
          'stun:a.example.com:3478',
          'stun:b.example.com:3478',
          'turn:b.example.com:3478?transport=udp',
          'turn:c.example.com:3478?transport=udp',
        ],
        username: 'u',
        credential: 'c',
      },
    ]);
    expect(servers).toEqual([
      { urls: ['stun:a.example.com:3478'] },
      {
        urls: ['turn:b.example.com:3478?transport=udp'],
        username: 'u',
        credential: 'c',
      },
    ]);
  });
});
