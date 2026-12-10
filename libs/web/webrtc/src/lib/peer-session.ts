import {
  IceCandidateSchema,
  SessionDescriptionSchema,
  type IceCandidate,
  type SessionDescription,
} from '@teleconsulta/contracts';
import {
  createNegotiationFlags,
  decideOnDescription,
} from './perfect-negotiation.js';

/** What goes through the signaling server, in the contracts' shapes. */
export type PeerSignal =
  | { kind: 'description'; description: SessionDescription }
  | { kind: 'candidate'; candidate: IceCandidate };

export type PeerSessionErrorKind =
  'signal-send-failed' | 'negotiation-failed' | 'candidate-failed';

/**
 * A failure inside the session. `cause` is for diagnosis by the caller and
 * must not go to the console in production: browser error messages can
 * quote parts of the SDP (LGPD, CLAUDE.md).
 */
export interface PeerSessionError {
  kind: PeerSessionErrorKind;
  cause: unknown;
}

export interface LocalTracks {
  audio: MediaStreamTrack | null;
  video: MediaStreamTrack | null;
}

export interface PeerSessionOptions {
  /** Patient: polite (gives way in a collision). Doctor: impolite. */
  polite: boolean;
  iceServers: RTCIceServer[];
  /** 'relay' forces TURN (manual test with ?ice=relay). */
  iceTransportPolicy?: RTCIceTransportPolicy;
  /** Sends a signal to the other side; may reject (not-admitted). */
  sendSignal: (signal: PeerSignal) => Promise<void>;
  onStateChange?: (state: RTCPeerConnectionState) => void;
  /** Called once, with the same stream for the whole session. */
  onRemoteStream?: (stream: MediaStream) => void;
  onError?: (error: PeerSessionError) => void;
  /** Tests pass a fake; the browser has no other implementation. */
  createPeerConnection?: (configuration: RTCConfiguration) => RTCPeerConnection;
  /** Tests pass a fake: Node has no MediaStream. */
  createMediaStream?: () => MediaStream;
}

export interface PeerSession {
  /** Impolite side (doctor): creates the audio and video transceivers. */
  start(): void;
  /** Applies a signal from the other side. Never rejects: see onError. */
  handleSignal(signal: PeerSignal): Promise<void>;
  /** The tracks to send; applied with replaceTrack, no renegotiation. */
  setLocalTracks(tracks: Partial<LocalTracks>): void;
  /** Removes every listener and closes the connection. Idempotent. */
  close(): void;
}

const KINDS = ['audio', 'video'] as const;
type Kind = (typeof KINDS)[number];

/**
 * One RTCPeerConnection for one call, with the W3C perfect negotiation
 * pattern and fixed transceivers (ADR 0012):
 *
 * - The doctor (impolite) creates one audio and one video transceiver,
 *   sendrecv, and so makes the offer. The patient (polite) uses the ones
 *   the offer creates: they start recvonly, so the patient turns them
 *   sendrecv and attaches its tracks between setRemoteDescription and
 *   setLocalDescription. Doing it later would fire negotiationneeded and
 *   make the patient offer.
 * - Turning the camera or microphone on and off is replaceTrack on the
 *   fixed sender: no renegotiation.
 * - With fixed transceivers the remote tracks arrive without a stream, so
 *   the session builds one MediaStream and keeps it for the whole call.
 */
export function createPeerSession(options: PeerSessionOptions): PeerSession {
  const pc = (options.createPeerConnection ?? defaultPeerConnection)({
    iceServers: options.iceServers,
    ...(options.iceTransportPolicy
      ? { iceTransportPolicy: options.iceTransportPolicy }
      : {}),
  });
  const remoteStream = (options.createMediaStream ?? defaultMediaStream)();
  const flags = createNegotiationFlags();
  const wanted: LocalTracks = { audio: null, video: null };
  /** Last track asked of each sender, so the same one is not set twice. */
  const requested = new Map<RTCRtpSender, MediaStreamTrack | null>();
  let pendingCandidates: IceCandidate[] = [];
  let remoteStreamAnnounced = false;
  let closed = false;

  const fail = (kind: PeerSessionErrorKind, cause: unknown): void => {
    if (!closed) {
      options.onError?.({ kind, cause });
    }
  };

  /** Sends a signal; a rejection becomes signal-send-failed. */
  const send = async (signal: PeerSignal): Promise<void> => {
    if (closed) {
      return;
    }
    try {
      await options.sendSignal(signal);
    } catch (cause: unknown) {
      fail('signal-send-failed', cause);
    }
  };

  /** Validates the local description against the contract, then sends. */
  const sendLocalDescription = async (): Promise<void> => {
    if (closed) {
      return;
    }
    const parsed = SessionDescriptionSchema.safeParse({
      type: pc.localDescription?.type,
      sdp: pc.localDescription?.sdp,
    });
    if (!parsed.success) {
      fail('negotiation-failed', parsed.error);
      return;
    }
    await send({ kind: 'description', description: parsed.data });
  };

  const transceiverOf = (kind: Kind): RTCRtpTransceiver | undefined =>
    pc.getTransceivers().find((t) => t.receiver.track.kind === kind);

  const applyTracks = (): void => {
    for (const kind of KINDS) {
      const sender = transceiverOf(kind)?.sender;
      if (!sender) {
        continue;
      }
      const current = requested.has(sender)
        ? requested.get(sender)
        : sender.track;
      if (current === wanted[kind]) {
        continue;
      }
      const track = wanted[kind];
      requested.set(sender, track);
      sender.replaceTrack(track).catch((cause: unknown) => {
        // Forget the failed request, so asking for the same track again
        // retries instead of being skipped as already applied.
        if (requested.get(sender) === track) {
          requested.delete(sender);
        }
        fail('negotiation-failed', cause);
      });
    }
  };

  const addCandidate = async (candidate: IceCandidate): Promise<void> => {
    try {
      await pc.addIceCandidate(candidate);
    } catch (cause: unknown) {
      if (flags.ignoreOffer) {
        // Expected (W3C pattern): the candidate belongs to the offer this
        // side ignored, so the browser has nothing to match it with.
        return;
      }
      fail('candidate-failed', cause);
    }
  };

  const drainCandidates = async (): Promise<void> => {
    const queued = pendingCandidates;
    pendingCandidates = [];
    for (const candidate of queued) {
      if (closed) {
        return;
      }
      await addCandidate(candidate);
    }
  };

  const handleDescription = async (
    description: SessionDescription,
  ): Promise<void> => {
    try {
      const decision = decideOnDescription(flags, {
        type: description.type,
        signalingState: pc.signalingState,
        polite: options.polite,
      });
      flags.ignoreOffer = decision.ignoreOffer;
      if (decision.ignoreOffer) {
        pendingCandidates = [];
        return;
      }

      flags.isSettingRemoteAnswerPending = description.type === 'answer';
      try {
        // On the polite side, an offer in have-local-offer rolls the own
        // offer back implicitly.
        await pc.setRemoteDescription(description);
      } finally {
        flags.isSettingRemoteAnswerPending = false;
      }
      if (closed) {
        return;
      }
      await drainCandidates();

      if (description.type === 'offer') {
        // Before the answer: transceivers created by the offer are
        // recvonly. Without this the answer says recvonly and the other
        // side receives nothing, with no error anywhere.
        for (const kind of KINDS) {
          const transceiver = transceiverOf(kind);
          if (transceiver && transceiver.direction !== 'sendrecv') {
            transceiver.direction = 'sendrecv';
          }
        }
        applyTracks();
        await pc.setLocalDescription();
        await sendLocalDescription();
      }
    } catch (cause: unknown) {
      fail('negotiation-failed', cause);
    }
  };

  const handleCandidate = async (candidate: IceCandidate): Promise<void> => {
    if (flags.ignoreOffer) {
      return;
    }
    if (pc.remoteDescription === null) {
      pendingCandidates.push(candidate);
      return;
    }
    await addCandidate(candidate);
  };

  const onNegotiationNeeded = async (): Promise<void> => {
    if (closed) {
      return;
    }
    try {
      flags.makingOffer = true;
      await pc.setLocalDescription();
      await sendLocalDescription();
    } catch (cause: unknown) {
      fail('negotiation-failed', cause);
    } finally {
      flags.makingOffer = false;
    }
  };

  const onIceCandidate = (event: RTCPeerConnectionIceEvent): void => {
    // null marks the end of gathering; the contract has no shape for it
    // and the other side does not need it.
    if (closed || event.candidate === null) {
      return;
    }
    const parsed = IceCandidateSchema.safeParse(event.candidate.toJSON());
    if (!parsed.success) {
      fail('candidate-failed', parsed.error);
      return;
    }
    void send({ kind: 'candidate', candidate: parsed.data });
  };

  const onTrack = (event: RTCTrackEvent): void => {
    if (closed) {
      return;
    }
    // ontrack fires again on renegotiation: add each track only once.
    if (!remoteStream.getTracks().includes(event.track)) {
      remoteStream.addTrack(event.track);
    }
    if (!remoteStreamAnnounced) {
      remoteStreamAnnounced = true;
      options.onRemoteStream?.(remoteStream);
    }
  };

  const onConnectionStateChange = (): void => {
    if (!closed) {
      options.onStateChange?.(pc.connectionState);
    }
  };

  const listeners = [
    ['negotiationneeded', onNegotiationNeeded],
    ['icecandidate', onIceCandidate],
    ['track', onTrack],
    ['connectionstatechange', onConnectionStateChange],
  ] as const;
  for (const [type, listener] of listeners) {
    pc.addEventListener(type, listener as EventListener);
  }

  return {
    start(): void {
      // The polite side never creates transceivers: it answers with the
      // ones the offer brings. Calling start() on it does nothing.
      if (closed || options.polite || pc.getTransceivers().length > 0) {
        return;
      }
      for (const kind of KINDS) {
        pc.addTransceiver(kind, { direction: 'sendrecv' });
      }
      applyTracks();
    },

    async handleSignal(signal: PeerSignal): Promise<void> {
      if (closed) {
        return;
      }
      if (signal.kind === 'description') {
        await handleDescription(signal.description);
      } else {
        await handleCandidate(signal.candidate);
      }
    },

    setLocalTracks(tracks: Partial<LocalTracks>): void {
      if (closed) {
        return;
      }
      for (const kind of KINDS) {
        const track = tracks[kind];
        if (track !== undefined) {
          wanted[kind] = track;
        }
      }
      applyTracks();
    },

    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      pendingCandidates = [];
      for (const [type, listener] of listeners) {
        pc.removeEventListener(type, listener as EventListener);
      }
      // The local tracks belong to the page (they outlive the call), so
      // they are not stopped here.
      pc.close();
    },
  };
}

function defaultPeerConnection(
  configuration: RTCConfiguration,
): RTCPeerConnection {
  return new RTCPeerConnection(configuration);
}

function defaultMediaStream(): MediaStream {
  return new MediaStream();
}
