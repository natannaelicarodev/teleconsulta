import {
  callMachine,
  type CallEvent,
  type CallInput,
} from '@teleconsulta/call-machine';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createActor, type Actor, type SnapshotFrom } from 'xstate';
import { useSignalingConfig } from '@/features/consultations/SignalingConfigProvider';

export type LobbySnapshot = SnapshotFrom<typeof callMachine>;
type LobbyActor = Actor<typeof callMachine>;

/** What the hook fills in from the signaling config. */
type ProvidedByHook = 'client' | 'baseUrl' | 'createPeerSession' | 'fetch';

/** The machine input without what this hook provides. */
export type LobbyOptions =
  | Omit<Extract<CallInput, { role: 'doctor' }>, ProvidedByHook>
  | Omit<Extract<CallInput, { role: 'patient' }>, ProvidedByHook>;

export interface Lobby {
  /** Null until the machine starts (no options yet). */
  snapshot: LobbySnapshot | null;
  send(event: CallEvent): void;
}

/**
 * Runs the call machine (libs/web/call-machine) for this page.
 * `options` must keep its identity while it does not change (useMemo);
 * null means "not yet" (server asleep, consultation not checked).
 *
 * The actor and its signaling client are created in the effect and
 * stopped in its cleanup, so StrictMode's mount, unmount, mount and
 * leaving the page leave no socket or listener behind.
 */
export function useLobby(options: LobbyOptions | null): Lobby {
  const { baseUrl, createClient, createPeerSession } = useSignalingConfig();
  const [actor, setActor] = useState<LobbyActor | null>(null);

  useEffect(() => {
    if (options === null) {
      return;
    }
    const input: CallInput = {
      ...options,
      client: createClient(baseUrl),
      baseUrl,
      // Tests only: the real session lives in the call machine, so the app
      // never touches RTCPeerConnection.
      ...(createPeerSession ? { createPeerSession } : {}),
    };
    const next = createActor(callMachine, { input });
    next.start();
    setActor(next);
    return () => {
      next.stop();
      setActor((current) => (current === next ? null : current));
    };
  }, [options, baseUrl, createClient, createPeerSession]);

  const subscribe = useCallback(
    (onChange: () => void) => {
      if (actor === null) {
        return () => undefined;
      }
      const subscription = actor.subscribe(onChange);
      return () => subscription.unsubscribe();
    },
    [actor],
  );
  const getSnapshot = useCallback(
    () => (actor === null ? null : actor.getSnapshot()),
    [actor],
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);
  const send = useCallback((event: CallEvent) => actor?.send(event), [actor]);

  return { snapshot, send };
}
