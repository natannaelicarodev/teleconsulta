import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SignalingConfigProvider } from '@/features/consultations/SignalingConfigProvider';
import { jsonResponse, stubFetch } from '@/test-utils/fake-fetch';
import { createFakeSignaling } from '@/test-utils/fake-signaling';
import {
  HEALTH_RETRIES,
  healthRetryDelay,
  useServerWakeup,
  WAKEUP_NOTICE_DELAY_MS,
} from './useServerWakeup';

function renderWakeup(options?: { enabled?: boolean }) {
  const queryClient = new QueryClient();
  const signaling = createFakeSignaling();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <SignalingConfigProvider value={signaling.config}>
        {children}
      </SignalingConfigProvider>
    </QueryClientProvider>
  );
  return renderHook(
    ({ enabled }: { enabled?: boolean }) => useServerWakeup({ enabled }),
    { wrapper, initialProps: { enabled: options?.enabled } },
  );
}

/** Advances the fake clock and lets promises and React settle. */
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** Total time of every retry delay, plus slack for the requests. */
const ALL_RETRIES_MS =
  Array.from({ length: HEALTH_RETRIES }, (_, i) => healthRetryDelay(i)).reduce(
    (total, delay) => total + delay,
    0,
  ) + 1_000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useServerWakeup', () => {
  it('backs off from 1 s up to 10 s, for about a minute in total', () => {
    expect(
      Array.from({ length: HEALTH_RETRIES }, (_, i) => healthRetryDelay(i)),
    ).toEqual([1_000, 2_000, 4_000, 8_000, 10_000, 10_000, 10_000, 10_000]);
    expect(ALL_RETRIES_MS).toBeGreaterThanOrEqual(55_000);
  });

  it('does nothing while not enabled', async () => {
    const calls = stubFetch(() => jsonResponse(200, { status: 'ok' }));
    const { result } = renderWakeup({ enabled: false });
    await advance(5_000);
    expect(result.current.status).toBe('idle');
    expect(calls).toHaveLength(0);
  });

  it('says the server is waking up only after 2 s without an answer', async () => {
    stubFetch(() => new Promise<Response>(() => undefined));
    const { result } = renderWakeup();

    await advance(WAKEUP_NOTICE_DELAY_MS - 1);
    expect(result.current.status).toBe('checking');
    await advance(1);
    expect(result.current.status).toBe('waking');
  });

  it('is ready at once when the server answers within 2 s', async () => {
    stubFetch(() => jsonResponse(200, { status: 'ok' }));
    const { result } = renderWakeup();
    await advance(10);
    expect(result.current.status).toBe('ready');
    await advance(WAKEUP_NOTICE_DELAY_MS);
    expect(result.current.status).toBe('ready');
  });

  it('keeps trying and gets ready after a few failures', async () => {
    let failures = 3;
    const calls = stubFetch(() => {
      if (failures > 0) {
        failures -= 1;
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return jsonResponse(200, { status: 'ok' });
    });
    const { result } = renderWakeup();

    await advance(WAKEUP_NOTICE_DELAY_MS);
    expect(result.current.status).toBe('waking');
    await advance(1_000 + 2_000 + 4_000);
    expect(result.current.status).toBe('ready');
    expect(calls).toHaveLength(4);
  });

  it('treats a /health body the contracts do not allow as a failure', async () => {
    stubFetch(() => jsonResponse(200, { status: 'sleeping' }));
    const { result } = renderWakeup();
    await advance(ALL_RETRIES_MS);
    expect(result.current.status).toBe('failed');
  });

  it('gives up after every retry, and "Tentar de novo" starts over', async () => {
    let up = false;
    const calls = stubFetch(() =>
      up
        ? jsonResponse(200, { status: 'ok' })
        : Promise.reject(new TypeError('Failed to fetch')),
    );
    const { result } = renderWakeup();

    await advance(ALL_RETRIES_MS);
    expect(result.current.status).toBe('failed');
    expect(calls).toHaveLength(HEALTH_RETRIES + 1);

    up = true;
    act(() => result.current.retry());
    expect(result.current.status).toBe('checking');
    await advance(10);
    expect(result.current.status).toBe('ready');
  });

  it('after "Tentar de novo", waits 2 s again before saying the server is waking up', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    const { result } = renderWakeup();
    await advance(ALL_RETRIES_MS);
    expect(result.current.status).toBe('failed');

    stubFetch(() => new Promise<Response>(() => undefined));
    act(() => result.current.retry());
    await advance(WAKEUP_NOTICE_DELAY_MS - 1);
    expect(result.current.status).toBe('checking');
    await advance(1);
    expect(result.current.status).toBe('waking');
  });
});
