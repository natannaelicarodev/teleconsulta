import type { LocalMedia, LocalMediaSnapshot } from '@teleconsulta/media';
import {
  createPeerSession,
  type LocalTracks,
  type PeerSession,
  type PeerSessionErrorKind,
  type PeerSessionOptions,
  type PeerSignal,
} from '@teleconsulta/webrtc';
import { fromCallback } from 'xstate';
import {
  fetchIceServers,
  type IceServersFallbackReason,
} from './ice-servers.js';
import type { SignalingClient } from './signaling-client.js';

/**
 * Signals that may wait for the session (the patient is still fetching the
 * TURN credential when the offer arrives). A normal start is an offer and a
 * few dozen candidates at most; far more means something is wrong.
 */
export const MAX_QUEUED_SIGNALS = 50;

export type PeerSessionFactory = (options: PeerSessionOptions) => PeerSession;

/**
 * Failures that end the call before it connects:
 * - `session-unavailable`: the browser could not create the connection
 *   (no WebRTC);
 * - `signal-queue-overflow`: more than MAX_QUEUED_SIGNALS arrived before
 *   the session existed. Dropping one would lose the offer or a candidate
 *   in silence and leave the call hanging until the 30 s deadline.
 */
export type PeerFatalKind = 'session-unavailable' | 'signal-queue-overflow';

/** Errors kept in the context: the session's own and the fatal ones. */
export type CallPeerErrorKind = PeerSessionErrorKind | PeerFatalKind;

/** What the peer actor tells the machine. */
export type PeerActorEvent =
  | { type: 'PEER_STATE'; state: RTCPeerConnectionState }
  | { type: 'REMOTE_STREAM'; stream: MediaStream }
  | { type: 'PEER_ERROR'; kind: PeerSessionErrorKind }
  | { type: 'PEER_FATAL'; kind: PeerFatalKind }
  | { type: 'ICE_FALLBACK'; reason: IceServersFallbackReason };

export interface PeerActorInput {
  /** Patient: true (gives way in an offer collision). Doctor: false. */
  polite: boolean;
  baseUrl: string;
  consultationId: string;
  /** Doctor key or patient token, for GET /ice-servers. */
  credential: string;
  iceTransportPolicy?: RTCIceTransportPolicy;
  localMedia: LocalMedia;
  client: SignalingClient;
  createPeerSession?: PeerSessionFactory;
  fetch?: typeof fetch;
}

export type PeerCommand = { type: 'signal'; signal: PeerSignal };

function tracksOf(snapshot: LocalMediaSnapshot): LocalTracks {
  return {
    audio: snapshot.audioStream?.getAudioTracks()[0] ?? null,
    video: snapshot.videoStream?.getVideoTracks()[0] ?? null,
  };
}

/**
 * Wraps one PeerSession (libs/web/webrtc) for the call machine:
 *
 * 1. fetches the ICE servers (TURN credential; STUN only on any failure);
 * 2. creates the session: the doctor starts it and so makes the offer, the
 *    patient only answers;
 * 3. hands it the local tracks on every change of the local media;
 * 4. passes the other side's signals, queued until the session exists.
 *
 * Stopping it aborts the fetch, closes the session and drops the queue. It
 * never stops the local tracks: they belong to the page.
 */
export const peerActor = fromCallback<
  PeerCommand,
  PeerActorInput,
  PeerActorEvent
>(({ input, sendBack, receive }) => {
  const queue: PeerSignal[] = [];
  const abort = new AbortController();
  let session: PeerSession | null = null;
  let stopped = false;
  let failed = false;
  let unsubscribeMedia: () => void = () => undefined;

  const fail = (kind: PeerFatalKind): void => {
    if (!failed) {
      failed = true;
      sendBack({ type: 'PEER_FATAL', kind });
    }
  };

  receive(({ signal }) => {
    if (failed) {
      return;
    }
    if (session !== null) {
      void session.handleSignal(signal);
      return;
    }
    queue.push(signal);
    if (queue.length > MAX_QUEUED_SIGNALS) {
      queue.length = 0;
      fail('signal-queue-overflow');
    }
  });

  const sendSignal = async (signal: PeerSignal): Promise<void> => {
    const { client } = input;
    const result =
      signal.kind === 'description'
        ? await client.sendDescription(signal.description)
        : await client.sendCandidate(signal.candidate);
    if (!result.ok) {
      // The session reports it as `signal-send-failed`. The message is
      // only the error code: nothing from the SDP.
      throw new Error(result.error);
    }
  };

  const begin = async (): Promise<void> => {
    const ice = await fetchIceServers(
      input.baseUrl,
      input.consultationId,
      input.credential,
      {
        signal: abort.signal,
        ...(input.fetch ? { fetch: input.fetch } : {}),
      },
    );
    if (stopped || failed) {
      return;
    }
    if (!ice.ok) {
      sendBack({ type: 'ICE_FALLBACK', reason: ice.reason });
    }
    const create = input.createPeerSession ?? createPeerSession;
    let created: PeerSession;
    try {
      created = create({
        polite: input.polite,
        iceServers: ice.iceServers,
        ...(input.iceTransportPolicy
          ? { iceTransportPolicy: input.iceTransportPolicy }
          : {}),
        sendSignal,
        onStateChange: (state) => sendBack({ type: 'PEER_STATE', state }),
        onRemoteStream: (stream) => sendBack({ type: 'REMOTE_STREAM', stream }),
        // Only the kind: the cause can quote the SDP (LGPD).
        onError: (error) => sendBack({ type: 'PEER_ERROR', kind: error.kind }),
      });
    } catch {
      // RTCPeerConnection is missing or refused the configuration: the
      // call cannot happen in this browser.
      fail('session-unavailable');
      return;
    }
    session = created;
    const { localMedia } = input;
    created.setLocalTracks(tracksOf(localMedia.getSnapshot()));
    unsubscribeMedia = localMedia.subscribe(() =>
      created.setLocalTracks(tracksOf(localMedia.getSnapshot())),
    );
    if (!input.polite) {
      created.start();
    }
    for (const signal of queue.splice(0)) {
      void created.handleSignal(signal);
    }
  };

  void begin();

  return () => {
    stopped = true;
    abort.abort();
    unsubscribeMedia();
    session?.close();
    session = null;
    queue.length = 0;
  };
});
