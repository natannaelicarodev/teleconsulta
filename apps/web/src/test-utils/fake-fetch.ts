import { vi } from 'vitest';

export type FetchHandler = (
  url: string,
  init: RequestInit | undefined,
) => Response | Promise<Response>;

export const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/**
 * Replaces fetch with `handler` and returns the calls. Unstubbed by
 * vi.unstubAllGlobals() (see the afterEach in the specs).
 */
export function stubFetch(handler: FetchHandler): Array<{
  url: string;
  method: string;
}> {
  const calls: Array<{ url: string; method: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET' });
      return handler(url, init);
    }),
  );
  return calls;
}

/** A server that is awake, with the given consultations. */
export function awakeServer(
  consultations: string[],
  created = { consultationId: '', doctorKey: '' },
): FetchHandler {
  return (url, init) => {
    const path = new URL(url).pathname;
    if (path === '/health') {
      return jsonResponse(200, { status: 'ok' });
    }
    if (path === '/consultations' && init?.method === 'POST') {
      return jsonResponse(201, created);
    }
    const match = /^\/consultations\/(.+)$/.exec(path);
    if (match?.[1] && consultations.includes(match[1])) {
      return jsonResponse(200, { consultationId: match[1], status: 'open' });
    }
    return jsonResponse(404, { error: 'not-found' });
  };
}
