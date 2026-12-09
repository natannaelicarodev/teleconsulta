import {
  IceServersResponseSchema,
  type IceServer,
} from '@teleconsulta/contracts';
import type { MeteredConfig } from '../config';

/**
 * Credentials live 4 h and are delivered only while at least 2 h remain
 * (ADR 0011): the expiry is a hard cutoff that drops calls in progress.
 */
export const TURN_CREDENTIAL_TTL_SECONDS = 4 * 60 * 60;

/** Each Metered request must answer within this, or TURN is skipped. */
export const METERED_TIMEOUT_MS = 5_000;

/** The list is paginated; we never read more than this many pages. */
export const MAX_LIST_PAGES = 3;

/**
 * Our credentials carry their absolute expiry in the label, because
 * Metered's list returns neither the creation nor the expiry time.
 */
export const LABEL_PREFIX = 'teleconsulta-signaling-exp-';

/** Free and keyless (Cloudflare's STUN): always first, and the fallback. */
export const PUBLIC_STUN_SERVERS: IceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export type TurnFailure =
  | 'timeout'
  | 'network'
  | 'http-status'
  | 'invalid-response'
  | 'no-turn-urls'
  | 'creation-limit'
  | 'backoff'
  | 'unexpected';

/** Why TURN credentials are unavailable. Never carries a secret. */
export class TurnCredentialsError extends Error {
  constructor(readonly reason: TurnFailure) {
    super(`TURN credentials failed: ${reason}`);
    this.name = 'TurnCredentialsError';
  }
}

export interface MeteredCredential {
  username: string;
  password: string;
  /** Credential-scoped key: only reads this credential's ICE servers. */
  apiKey: string;
  /** Epoch ms, read from our label. */
  expiresAtMs: number;
}

export interface MeteredClient {
  /** Creates a credential expiring at expiresAtMs (label included). */
  create(expiresAtMs: number): Promise<MeteredCredential>;
  /** Our non-expired credentials with a readable label. */
  list(): Promise<MeteredCredential[]>;
  /** The filtered ICE servers of one credential (TURN only). */
  iceServers(credential: MeteredCredential): Promise<IceServer[]>;
  remove(username: string): Promise<void>;
}

export function labelFor(expiresAtMs: number): string {
  return `${LABEL_PREFIX}${Math.floor(expiresAtMs / 1_000)}`;
}

/** Epoch ms from one of our labels; null for anything else. */
export function parseLabel(label: unknown): number | null {
  if (typeof label !== 'string') {
    return null;
  }
  const match = /^teleconsulta-signaling-exp-(\d{10})$/.exec(label);
  return match ? Number(match[1]) * 1_000 : null;
}

export interface MeteredClientOptions {
  config: MeteredConfig;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512;
}

export function createMeteredClient({
  config,
  fetch: fetchImpl = fetch,
  timeoutMs = METERED_TIMEOUT_MS,
}: MeteredClientOptions): MeteredClient {
  const base = `https://${config.appName}.metered.live`;

  /** URLs are built with URL/URLSearchParams; errors never carry them. */
  function url(path: string, params: Record<string, string>): URL {
    const result = new URL(path, base);
    for (const [key, value] of Object.entries(params)) {
      result.searchParams.set(key, value);
    }
    return result;
  }

  async function call(target: URL, init: RequestInit = {}): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(target, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      // The error may quote the URL (and the key in it): only the kind is kept.
      throw new TurnCredentialsError(
        error instanceof Error && error.name === 'TimeoutError'
          ? 'timeout'
          : 'network',
      );
    }
    if (!response.ok) {
      throw new TurnCredentialsError('http-status');
    }
    try {
      return await response.json();
    } catch (error) {
      throw new TurnCredentialsError(
        error instanceof Error && error.name === 'TimeoutError'
          ? 'timeout'
          : 'invalid-response',
      );
    }
  }

  function credentialFrom(
    value: unknown,
    expiresAtMs: number,
  ): MeteredCredential {
    if (
      !isRecord(value) ||
      !nonEmptyString(value['username']) ||
      !nonEmptyString(value['password']) ||
      !nonEmptyString(value['apiKey'])
    ) {
      throw new TurnCredentialsError('invalid-response');
    }
    return {
      username: value['username'],
      password: value['password'],
      apiKey: value['apiKey'],
      expiresAtMs,
    };
  }

  return {
    async create(expiresAtMs) {
      const body = await call(
        url('/api/v1/turn/credential', { secretKey: config.secretKey }),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expiryInSeconds: TURN_CREDENTIAL_TTL_SECONDS,
            label: labelFor(expiresAtMs),
          }),
        },
      );
      return credentialFrom(body, expiresAtMs);
    },

    async list() {
      const found: MeteredCredential[] = [];
      for (let page = 1; page <= MAX_LIST_PAGES; page++) {
        const body = await call(
          url('/api/v2/turn/credentials', {
            secretKey: config.secretKey,
            page: String(page),
          }),
        );
        if (!isRecord(body) || !Array.isArray(body['data'])) {
          throw new TurnCredentialsError('invalid-response');
        }
        for (const item of body['data']) {
          // Never reuse a credential whose expiry we cannot read.
          const expiresAtMs = isRecord(item) ? parseLabel(item['label']) : null;
          if (
            expiresAtMs === null ||
            !isRecord(item) ||
            item['expired'] === true
          ) {
            continue;
          }
          try {
            found.push(credentialFrom(item, expiresAtMs));
          } catch (error) {
            if (!(error instanceof TurnCredentialsError)) {
              throw error;
            }
            // A malformed entry is skipped, like an unreadable label.
          }
        }
        const pagination = body['pagination'];
        const totalPages = isRecord(pagination) ? pagination['total_pages'] : 1;
        if (typeof totalPages !== 'number' || page >= totalPages) {
          break;
        }
      }
      return found;
    },

    async iceServers(credential) {
      const body = await call(
        url('/api/v1/turn/credentials', { apiKey: credential.apiKey }),
      );
      const parsed = IceServersResponseSchema.shape.iceServers.safeParse(body);
      if (!parsed.success) {
        throw new TurnCredentialsError('invalid-response');
      }
      // Every TURN entry must belong to the credential we asked about.
      for (const server of parsed.data) {
        if (
          server.username !== undefined &&
          server.username !== credential.username
        ) {
          throw new TurnCredentialsError('invalid-response');
        }
      }
      const turn = filterTurnServers(parsed.data);
      if (turn.length === 0) {
        throw new TurnCredentialsError('no-turn-urls');
      }
      return turn;
    },

    async remove(username) {
      await call(
        url('/api/v1/turn/credential', { secretKey: config.secretKey }),
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username }),
        },
      );
    },
  };
}

interface ParsedIceUrl {
  scheme: 'stun' | 'turn' | 'turns';
  port: number;
  transport: 'udp' | 'tcp';
}

const DEFAULT_PORT: Record<ParsedIceUrl['scheme'], number> = {
  stun: 3478,
  turn: 3478,
  turns: 5349,
};

/** stun:host[:port], turn(s):host[:port][?transport=udp|tcp] (RFC 7064/7065). */
export function parseIceUrl(url: string): ParsedIceUrl | null {
  const match =
    /^(stun|turns?):([A-Za-z0-9.-]+)(?::(\d{1,5}))?(?:\?transport=(udp|tcp))?$/.exec(
      url,
    );
  if (!match) {
    return null;
  }
  const scheme = match[1] as ParsedIceUrl['scheme'];
  const port = match[3] === undefined ? DEFAULT_PORT[scheme] : Number(match[3]);
  const transport =
    (match[4] as 'udp' | 'tcp' | undefined) ??
    (scheme === 'turns' ? 'tcp' : 'udp');
  if (scheme === 'stun' && match[4] !== undefined) {
    return null;
  }
  return { scheme, port, transport };
}

type Wanted = Pick<ParsedIceUrl, 'scheme' | 'port' | 'transport'>;

/**
 * Slots we fill, at most one URL each, in this order; within a slot the
 * first matching option wins. With our STUN that is 4 URLs: Firefox warns
 * and slows ICE down with 5 or more.
 */
const SLOTS: ReadonlyArray<ReadonlyArray<Wanted>> = [
  [{ scheme: 'turn', port: 80, transport: 'udp' }],
  [{ scheme: 'turn', port: 80, transport: 'tcp' }],
  // 443 gets through most firewalls; TLS (turns) when offered.
  [
    { scheme: 'turns', port: 443, transport: 'tcp' },
    { scheme: 'turn', port: 443, transport: 'tcp' },
  ],
];

/**
 * Metered returns its own STUN plus 4 or 5 TURN URLs. Keeps up to 3 TURN
 * URLs, chosen by rule (scheme, port, transport) rather than exact string,
 * so a renamed host still works. A TURN URL needs username and credential.
 */
export function filterTurnServers(servers: IceServer[]): IceServer[] {
  const candidates: Array<{
    url: string;
    parsed: ParsedIceUrl;
    server: IceServer;
  }> = [];
  for (const server of servers) {
    if (server.username === undefined || server.credential === undefined) {
      continue;
    }
    const urls = typeof server.urls === 'string' ? [server.urls] : server.urls;
    for (const url of urls) {
      const parsed = parseIceUrl(url);
      if (parsed && parsed.scheme !== 'stun') {
        candidates.push({ url, parsed, server });
      }
    }
  }

  const result: IceServer[] = [];
  for (const options of SLOTS) {
    let chosen: (typeof candidates)[number] | undefined;
    for (const wanted of options) {
      chosen = candidates.find(
        ({ parsed }) =>
          parsed.scheme === wanted.scheme &&
          parsed.port === wanted.port &&
          parsed.transport === wanted.transport,
      );
      if (chosen) {
        break;
      }
    }
    if (!chosen) {
      continue;
    }
    const { url, server } = chosen;
    const group = result.find(
      (entry) =>
        entry.username === server.username &&
        entry.credential === server.credential,
    );
    if (group && Array.isArray(group.urls)) {
      group.urls.push(url);
    } else {
      result.push({
        urls: [url],
        username: server.username,
        credential: server.credential,
      });
    }
  }
  return result;
}
