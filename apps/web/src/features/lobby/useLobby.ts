import {
  lobbyMachine,
  type LobbyEvent,
  type LobbyInput,
} from '@teleconsulta/call-machine';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createActor, type Actor, type SnapshotFrom } from 'xstate';
import { useSignalingConfig } from '@/features/consultations/SignalingConfigProvider';

export type LobbySnapshot = SnapshotFrom<typeof lobbyMachine>;
type LobbyActor = Actor<typeof lobbyMachine>;

/** The machine input without the client, which this hook creates. */
export type LobbyOptions =
  | Omit<Extract<LobbyInput, { role: 'doctor' }>, 'client'>
  | Omit<Extract<LobbyInput, { role: 'patient' }>, 'client'>;

function toInput(
  options: LobbyOptions,
  client: LobbyInput['client'],
): LobbyInput {
  return { ...options, client };
}

export interface Lobby {
  /** Null until the machine starts (no options yet). */
  snapshot: LobbySnapshot | null;
  send(event: LobbyEvent): void;
}

/**
 * Runs the waiting-room machine (libs/web/call-machine) for this page.
 * `options` must keep its identity while it does not change (useMemo);
 * null means "not yet" (server asleep, consultation not checked).
 *
 * The actor and its signaling client are created in the effect and
 * stopped in its cleanup, so StrictMode's mount, unmount, mount and
 * leaving the page leave no socket or listener behind.
 */
export function useLobby(options: LobbyOptions | null): Lobby {
  const { baseUrl, createClient } = useSignalingConfig();
  const [actor, setActor] = useState<LobbyActor | null>(null);

  useEffect(() => {
    if (options === null) {
      return;
    }
    const next = createActor(lobbyMachine, {
      input: toInput(options, createClient(baseUrl)),
    });
    next.start();
    setActor(next);
    return () => {
      next.stop();
      setActor((current) => (current === next ? null : current));
    };
  }, [options, baseUrl, createClient]);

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
  const send = useCallback((event: LobbyEvent) => actor?.send(event), [actor]);

  return { snapshot, send };
}
