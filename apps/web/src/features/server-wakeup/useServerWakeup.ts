import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { fetchHealth } from '@/features/consultations/api';
import { useSignalingConfig } from '@/features/consultations/SignalingConfigProvider';

/** After this long without an answer, the page says the server is waking up. */
export const WAKEUP_NOTICE_DELAY_MS = 2_000;

/** Retries of GET /health before giving up: about a minute in total. */
export const HEALTH_RETRIES = 8;

/** 1 s, 2 s, 4 s, 8 s, then 10 s between attempts. */
export function healthRetryDelay(failureCount: number): number {
  return Math.min(1_000 * 2 ** failureCount, 10_000);
}

/**
 * - `idle`: not asked yet.
 * - `checking`: waiting for GET /health, for less than 2 s.
 * - `waking`: still waiting after 2 s: the Railway server is probably
 *   asleep and starting.
 * - `ready`: the server answered.
 * - `failed`: no answer after every retry.
 */
export type ServerWakeupStatus =
  'idle' | 'checking' | 'waking' | 'ready' | 'failed';

export interface ServerWakeup {
  status: ServerWakeupStatus;
  retry(): void;
}

/**
 * A page opened after this long checks the server again, in the background:
 * the status stays `ready` meanwhile (see below).
 */
const HEALTH_STALE_MS = 30_000;

export const healthQueryKey = (baseUrl: string) => ['health', baseUrl] as const;

/**
 * Wakes the signaling server (Railway's free plan sleeps when idle) and
 * reports progress. Socket.IO reconnects by itself later; this only covers
 * the first contact.
 */
export function useServerWakeup({ enabled = true } = {}): ServerWakeup {
  const { baseUrl } = useSignalingConfig();
  const queryClient = useQueryClient();
  const queryKey = healthQueryKey(baseUrl);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchHealth(baseUrl, signal),
    enabled,
    retry: HEALTH_RETRIES,
    retryDelay: healthRetryDelay,
    // Socket.IO reconnects by itself: a refetch on focus or reconnect would
    // only add noise.
    staleTime: HEALTH_STALE_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // Each "Tentar de novo" starts a new attempt with its own 2 s delay.
  const [attempt, setAttempt] = useState(0);
  const [slowAttempt, setSlowAttempt] = useState<number | null>(null);
  const pending = enabled && query.isPending;

  useEffect(() => {
    if (!pending) {
      return;
    }
    const timer = setTimeout(
      () => setSlowAttempt(attempt),
      WAKEUP_NOTICE_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [pending, attempt]);

  let status: ServerWakeupStatus;
  if (!enabled) {
    status = 'idle';
  } else if (query.data !== undefined) {
    // Kept after a failed refetch (TanStack keeps the data): once the
    // server answered, the page stays ready. A failed background check must
    // not close a working waiting room.
    status = 'ready';
  } else if (query.isError) {
    status = 'failed';
  } else {
    status = slowAttempt === attempt ? 'waking' : 'checking';
  }

  return {
    status,
    retry: () => {
      setAttempt((value) => value + 1);
      void queryClient.resetQueries({ queryKey });
    },
  };
}
