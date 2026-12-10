import {
  IceServersResponseSchema,
  type IceServer,
} from '@teleconsulta/contracts';

/** Public STUN server: no account, no credential (CLAUDE.md). */
export const FALLBACK_ICE_SERVERS: IceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
];

/**
 * How long GET /ice-servers may take. A sleeping or stuck server must not
 * hold the call until the 30 s connecting deadline: past this, the call
 * goes on with STUN only.
 */
export const ICE_SERVERS_TIMEOUT_MS = 5_000;

/**
 * Why the list fell back to STUN only. For tests and diagnosis; it never
 * carries the credential.
 */
export type IceServersFallbackReason =
  'network' | 'timeout' | 'aborted' | `http-${number}` | 'invalid-response';

export type IceServersResult =
  | { ok: true; iceServers: IceServer[] }
  | {
      ok: false;
      iceServers: IceServer[];
      reason: IceServersFallbackReason;
    };

export interface FetchIceServersOptions {
  /** Aborts the request (the call ended or the page left). */
  signal?: AbortSignal;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/**
 * GET /ice-servers (ADR 0011): the TURN credential for this consultation,
 * asked with the doctor key or the patient token in the Authorization
 * header, never in the URL. Never rejects: any failure gives the public
 * STUN server, so the call can still connect on networks that do not need
 * TURN.
 */
export async function fetchIceServers(
  baseUrl: string,
  consultationId: string,
  credential: string,
  options: FetchIceServersOptions = {},
): Promise<IceServersResult> {
  const fallback = (reason: IceServersFallbackReason): IceServersResult => ({
    ok: false,
    iceServers: FALLBACK_ICE_SERVERS,
    reason,
  });
  const doFetch = options.fetch ?? fetch;
  const timeout = new AbortController();
  const timer = setTimeout(
    () => timeout.abort(),
    options.timeoutMs ?? ICE_SERVERS_TIMEOUT_MS,
  );
  const onAbort = () => timeout.abort();
  options.signal?.addEventListener('abort', onAbort);
  if (options.signal?.aborted) {
    timeout.abort();
  }
  const url = `${baseUrl}/ice-servers?consultationId=${encodeURIComponent(consultationId)}`;
  try {
    const response = await doFetch(url, {
      headers: { Authorization: `Bearer ${credential}` },
      cache: 'no-store',
      signal: timeout.signal,
    });
    if (!response.ok) {
      return fallback(`http-${response.status}`);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      // The body is not JSON: same answer as a body of the wrong shape.
      return fallback('invalid-response');
    }
    const parsed = IceServersResponseSchema.safeParse(body);
    return parsed.success
      ? { ok: true, iceServers: parsed.data.iceServers }
      : fallback('invalid-response');
  } catch {
    // fetch rejects on network failures and on abort; the signals tell
    // which one it was.
    if (options.signal?.aborted) {
      return fallback('aborted');
    }
    return fallback(timeout.signal.aborted ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}
