import {
  IceServersResponseSchema,
  type IceServer,
} from '@teleconsulta/contracts';
import type { TurnConfig } from '../config';

/**
 * Credentials live 2 h: longer than a demo consultation (the TURN
 * allocation is refreshed with the same credential, so it must outlive the
 * call) and short enough not to become a permanent credential.
 */
export const TURN_CREDENTIAL_TTL_SECONDS = 2 * 60 * 60;

/** Cloudflare must answer within this, or the call goes on with STUN only. */
export const CLOUDFLARE_TIMEOUT_MS = 5_000;

/** Free and keyless (Cloudflare's STUN): the fallback when TURN fails. */
export const PUBLIC_STUN_SERVERS: IceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export type TurnFailure =
  'timeout' | 'network' | 'http-status' | 'invalid-response' | 'no-turn-urls';

/** Why the credentials could not be generated. Never carries a secret. */
export class TurnCredentialsError extends Error {
  constructor(readonly reason: TurnFailure) {
    super(`TURN credentials failed: ${reason}`);
    this.name = 'TurnCredentialsError';
  }
}

export interface TurnProvider {
  /** Short-lived ICE servers (STUN + TURN). Throws TurnCredentialsError. */
  generate(): Promise<IceServer[]>;
}

export interface CloudflareTurnOptions {
  config: TurnConfig;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function createCloudflareTurn({
  config,
  fetch: fetchImpl = fetch,
  timeoutMs = CLOUDFLARE_TIMEOUT_MS,
}: CloudflareTurnOptions): TurnProvider {
  const url = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(
    config.keyId,
  )}/credentials/generate-ice-servers`;

  return {
    async generate() {
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.apiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: TURN_CREDENTIAL_TTL_SECONDS }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        throw new TurnCredentialsError(
          error instanceof Error && error.name === 'TimeoutError'
            ? 'timeout'
            : 'network',
        );
      }
      if (response.status !== 201 && response.status !== 200) {
        throw new TurnCredentialsError('http-status');
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        // The body is not JSON: same outcome as a JSON of the wrong shape.
        throw new TurnCredentialsError('invalid-response');
      }
      const parsed = IceServersResponseSchema.safeParse(body);
      if (!parsed.success) {
        throw new TurnCredentialsError('invalid-response');
      }
      const filtered = filterIceServers(parsed.data.iceServers);
      if (!filtered.some((server) => server.username !== undefined)) {
        throw new TurnCredentialsError('no-turn-urls');
      }
      return filtered;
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

/** What we keep, at most one URL each, in this order. */
const WANTED: ReadonlyArray<
  Pick<ParsedIceUrl, 'scheme' | 'port' | 'transport'>
> = [
  { scheme: 'stun', port: 3478, transport: 'udp' },
  { scheme: 'turn', port: 3478, transport: 'udp' },
  { scheme: 'turn', port: 3478, transport: 'tcp' },
  // TLS on 443 gets through most firewalls.
  { scheme: 'turns', port: 443, transport: 'tcp' },
];

/**
 * Cloudflare returns 2 STUN and 6 TURN URLs; Firefox warns and slows down
 * ICE with 5 or more. Keeps at most 4, chosen by rule (scheme, port,
 * transport) rather than by exact string, so a renamed host still works.
 * TURN URLs keep the credentials of the entry they came from.
 */
export function filterIceServers(servers: IceServer[]): IceServer[] {
  const picked = new Map<number, { url: string; server: IceServer }>();
  for (const server of servers) {
    const urls = typeof server.urls === 'string' ? [server.urls] : server.urls;
    for (const url of urls) {
      const parsed = parseIceUrl(url);
      if (!parsed) {
        continue;
      }
      const index = WANTED.findIndex(
        (wanted) =>
          wanted.scheme === parsed.scheme &&
          wanted.port === parsed.port &&
          wanted.transport === parsed.transport,
      );
      if (index === -1 || picked.has(index)) {
        continue;
      }
      // A TURN URL without credentials cannot be used.
      if (
        parsed.scheme !== 'stun' &&
        (server.username === undefined || server.credential === undefined)
      ) {
        continue;
      }
      picked.set(index, { url, server });
    }
  }

  const result: IceServer[] = [];
  const ordered = [...picked.entries()].sort(([a], [b]) => a - b);
  for (const [index, { url, server }] of ordered) {
    if (WANTED[index]?.scheme === 'stun') {
      result.push({ urls: [url] });
      continue;
    }
    const group = result.find(
      (entry) =>
        entry.username === server.username &&
        entry.credential === server.credential &&
        entry.username !== undefined,
    );
    if (group) {
      (group.urls as string[]).push(url);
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
