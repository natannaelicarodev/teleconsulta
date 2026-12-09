import {
  createMeteredClient,
  filterTurnServers,
  labelFor,
  MAX_LIST_PAGES,
  parseIceUrl,
  parseLabel,
  TURN_CREDENTIAL_TTL_SECONDS,
  TurnCredentialsError,
  type MeteredCredential,
} from './metered-turn';

const CONFIG = {
  appName: 'teleconsulta-app',
  secretKey: 'metered-secret-key-value',
};

const EXPIRES_AT = 1_800_000_000_000;

const CREDENTIAL: MeteredCredential = {
  username: 'metered-username',
  password: 'metered-password',
  apiKey: 'metered-api-key',
  expiresAtMs: EXPIRES_AT,
};

/** Metered's documented ICE servers answer (GET …/credentials?apiKey=). */
const METERED_ICE_SERVERS = [
  { urls: 'stun:relay.metered.ca:80' },
  {
    urls: 'turn:relay.metered.ca:80',
    username: 'metered-username',
    credential: 'metered-password',
  },
  {
    urls: 'turn:relay.metered.ca:80?transport=tcp',
    username: 'metered-username',
    credential: 'metered-password',
  },
  {
    urls: 'turn:relay.metered.ca:443',
    username: 'metered-username',
    credential: 'metered-password',
  },
  {
    urls: 'turn:relay.metered.ca:443?transport=tcp',
    username: 'metered-username',
    credential: 'metered-password',
  },
];

function fakeFetch(
  response: (
    url: string,
    init: RequestInit | undefined,
  ) => Promise<Response> | Response,
) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetchImpl = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      return response(url, init);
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

function client(fetch: typeof globalThis.fetch, timeoutMs?: number) {
  return createMeteredClient({ config: CONFIG, fetch, timeoutMs });
}

describe('labels', () => {
  it('carry the absolute expiry, in seconds', () => {
    expect(labelFor(EXPIRES_AT)).toBe('teleconsulta-signaling-exp-1800000000');
    expect(parseLabel(labelFor(EXPIRES_AT))).toBe(EXPIRES_AT);
  });

  it.each([
    null,
    undefined,
    42,
    'exampleLabel',
    'teleconsulta-signaling',
    'teleconsulta-signaling-exp-',
    'teleconsulta-signaling-exp-abc',
    'teleconsulta-signaling-exp-1800000000-x',
  ])('an unreadable label (%s) gives no expiry', (label) => {
    expect(parseLabel(label)).toBeNull();
  });
});

describe('createMeteredClient.create', () => {
  it('creates a 4 h credential labelled with its expiry, key in the query', async () => {
    const { calls, fetch } = fakeFetch(() =>
      json(200, {
        username: 'metered-username',
        password: 'metered-password',
        expiryInSeconds: TURN_CREDENTIAL_TTL_SECONDS,
        label: labelFor(EXPIRES_AT),
        apiKey: 'metered-api-key',
      }),
    );

    const credential = await client(fetch).create(EXPIRES_AT);

    expect(credential).toEqual(CREDENTIAL);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://teleconsulta-app.metered.live/api/v1/turn/credential?secretKey=metered-secret-key-value',
    );
    expect(calls[0]?.init?.method).toBe('POST');
    expect(TURN_CREDENTIAL_TTL_SECONDS).toBe(14_400);
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      expiryInSeconds: 14_400,
      label: 'teleconsulta-signaling-exp-1800000000',
    });
  });

  it('fails on an error status or a body without the credential', async () => {
    const refused = fakeFetch(() =>
      json(400, { message: 'Not subscribed to any turn server plan' }),
    );
    expect(await failure(client(refused.fetch).create(EXPIRES_AT))).toBe(
      'http-status',
    );
    const notJson = fakeFetch(() => new Response('<html>', { status: 200 }));
    expect(await failure(client(notJson.fetch).create(EXPIRES_AT))).toBe(
      'invalid-response',
    );
    const missing = fakeFetch(() => json(200, { username: 'u' }));
    expect(await failure(client(missing.fetch).create(EXPIRES_AT))).toBe(
      'invalid-response',
    );
  });
});

describe('createMeteredClient.list', () => {
  const item = (label: unknown, extra: Record<string, unknown> = {}) => ({
    username: `user-${String(label)}`,
    password: 'p',
    apiKey: 'k',
    expiryInSeconds: 14_400,
    label,
    expired: false,
    ...extra,
  });

  it('keeps only our readable, non-expired credentials', async () => {
    const { calls, fetch } = fakeFetch(() =>
      json(200, {
        data: [
          item(labelFor(EXPIRES_AT)),
          item('exampleLabel'),
          item(null),
          item(labelFor(EXPIRES_AT + 1_000), { expired: true }),
          { label: labelFor(EXPIRES_AT + 2_000) },
        ],
        pagination: { total_pages: 1, current_page: 1 },
      }),
    );

    const found = await client(fetch).list();

    expect(found).toEqual([
      {
        username: `user-${labelFor(EXPIRES_AT)}`,
        password: 'p',
        apiKey: 'k',
        expiresAtMs: EXPIRES_AT,
      },
    ]);
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]?.url ?? '');
    expect(url.pathname).toBe('/api/v2/turn/credentials');
    expect(url.searchParams.get('secretKey')).toBe(CONFIG.secretKey);
    expect(url.searchParams.get('page')).toBe('1');
  });

  it(`reads at most ${MAX_LIST_PAGES} pages`, async () => {
    const { calls, fetch } = fakeFetch((url) => {
      const page = Number(new URL(url).searchParams.get('page'));
      return json(200, {
        data: [item(labelFor(EXPIRES_AT + page * 1_000))],
        pagination: { total_pages: 10, current_page: page },
      });
    });

    const found = await client(fetch).list();

    expect(calls).toHaveLength(MAX_LIST_PAGES);
    expect(found).toHaveLength(MAX_LIST_PAGES);
  });

  it('fails on the free-plan refusal or an unexpected shape', async () => {
    const refused = fakeFetch(() =>
      json(400, { message: 'api not available under free plan' }),
    );
    expect(await failure(client(refused.fetch).list())).toBe('http-status');
    const wrong = fakeFetch(() => json(200, [item(labelFor(EXPIRES_AT))]));
    expect(await failure(client(wrong.fetch).list())).toBe('invalid-response');
  });
});

describe('createMeteredClient.iceServers', () => {
  it('asks with the credential apiKey and keeps 3 TURN URLs', async () => {
    const { calls, fetch } = fakeFetch(() => json(200, METERED_ICE_SERVERS));

    const servers = await client(fetch).iceServers(CREDENTIAL);

    expect(calls[0]?.url).toBe(
      'https://teleconsulta-app.metered.live/api/v1/turn/credentials?apiKey=metered-api-key',
    );
    expect(servers).toEqual([
      {
        urls: [
          'turn:relay.metered.ca:80',
          'turn:relay.metered.ca:80?transport=tcp',
          'turn:relay.metered.ca:443?transport=tcp',
        ],
        username: 'metered-username',
        credential: 'metered-password',
      },
    ]);
  });

  it('fails when an entry belongs to another username', async () => {
    const { fetch } = fakeFetch(() =>
      json(200, [
        ...METERED_ICE_SERVERS,
        {
          urls: 'turn:relay.metered.ca:3478',
          username: 'someone-else',
          credential: 'x',
        },
      ]),
    );
    expect(await failure(client(fetch).iceServers(CREDENTIAL))).toBe(
      'invalid-response',
    );
  });

  it('fails on a body that is not the documented array', async () => {
    const { fetch } = fakeFetch(() =>
      json(200, { iceServers: METERED_ICE_SERVERS }),
    );
    expect(await failure(client(fetch).iceServers(CREDENTIAL))).toBe(
      'invalid-response',
    );
  });

  it('fails when no TURN URL survives the filter', async () => {
    const { fetch } = fakeFetch(() =>
      json(200, [
        { urls: 'stun:relay.metered.ca:80' },
        {
          urls: 'turn:relay.metered.ca:9999',
          username: 'metered-username',
          credential: 'metered-password',
        },
      ]),
    );
    expect(await failure(client(fetch).iceServers(CREDENTIAL))).toBe(
      'no-turn-urls',
    );
  });
});

describe('createMeteredClient.remove', () => {
  it('deletes by username with the key in the query', async () => {
    const { calls, fetch } = fakeFetch(() =>
      json(200, { success: true, message: 'credential removed' }),
    );
    await client(fetch).remove('metered-username');
    expect(calls[0]?.url).toBe(
      'https://teleconsulta-app.metered.live/api/v1/turn/credential?secretKey=metered-secret-key-value',
    );
    expect(calls[0]?.init?.method).toBe('DELETE');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      username: 'metered-username',
    });
  });
});

const operations: Array<
  [string, (metered: ReturnType<typeof client>) => Promise<unknown>]
> = [
  ['create', (metered) => metered.create(EXPIRES_AT)],
  ['list', (metered) => metered.list()],
  ['iceServers', (metered) => metered.iceServers(CREDENTIAL)],
  ['remove', (metered) => metered.remove('metered-username')],
];

describe.each(operations)('every request (%s)', (_name, operation) => {
  it('is aborted when Metered does not answer in time', async () => {
    // Never answers on its own: only the request's AbortSignal ends it, so
    // the test fails if the client stops passing a timeout signal.
    const { calls, fetch } = fakeFetch(
      (_url, init) =>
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
    const outcome = failure(operation(client(fetch, 20)));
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

  it('reports a network error without the URL, the key or a cause', async () => {
    const { fetch } = fakeFetch((url) => {
      throw new TypeError(`fetch failed for ${url}`, {
        cause: new Error(`connect ECONNREFUSED ${url}`),
      });
    });
    const error: unknown = await operation(client(fetch)).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(TurnCredentialsError);
    const turnError = error as TurnCredentialsError;
    expect(turnError.reason).toBe('network');
    expect(turnError.cause).toBeUndefined();
    for (const secret of [
      CONFIG.secretKey,
      CREDENTIAL.apiKey,
      'metered.live',
    ]) {
      expect(turnError.message).not.toContain(secret);
      expect(String(turnError.stack)).not.toContain(secret);
    }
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

describe('filterTurnServers', () => {
  it('prefers TLS on 443 when offered, and chooses by rule, not host name', () => {
    const servers = filterTurnServers([
      {
        urls: [
          'turn:relay.example.net:443?transport=tcp',
          'turns:relay.example.net:443?transport=tcp',
          'turn:relay.example.net:80?transport=udp',
        ],
        username: 'u',
        credential: 'c',
      },
      { urls: 'stun:stun.example.net:80' },
    ]);
    expect(servers).toEqual([
      {
        urls: [
          'turn:relay.example.net:80?transport=udp',
          'turns:relay.example.net:443?transport=tcp',
        ],
        username: 'u',
        credential: 'c',
      },
    ]);
  });

  it('drops STUN and TURN URLs without credentials, and keeps one of each kind', () => {
    const servers = filterTurnServers([
      { urls: ['turn:a.example.com:80'] },
      {
        urls: [
          'stun:b.example.com:80',
          'turn:b.example.com:80',
          'turn:c.example.com:80',
        ],
        username: 'u',
        credential: 'c',
      },
    ]);
    expect(servers).toEqual([
      { urls: ['turn:b.example.com:80'], username: 'u', credential: 'c' },
    ]);
  });
});
