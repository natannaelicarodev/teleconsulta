// Test doubles for RTCPeerConnection and friends, which Node and jsdom do
// not have. Imported as `@teleconsulta/webrtc/testing`, only by tests.
//
// The fake follows the browser rules the session depends on, so a test
// that passes here would catch the same mistakes in a browser:
// - negotiationneeded is asynchronous, coalesced and only fired in stable;
//   addTransceiver and a direction change fire it, replaceTrack does not;
// - transceivers created by a remote offer start recvonly, and the answer
//   carries the intersection of the offered direction and the local one;
// - applying an answer records each transceiver's currentDirection;
// - addIceCandidate before a remote description, or an answer in stable,
//   throws InvalidStateError; an offer in have-local-offer is rolled back.

type MediaKind = 'audio' | 'video';

/** Minimal MediaStreamTrack: kind and id are all the session reads. */
export class FakeTrack extends EventTarget {
  private static count = 0;
  readonly id: string;

  constructor(readonly kind: MediaKind) {
    super();
    FakeTrack.count += 1;
    this.id = `${kind}-${FakeTrack.count}`;
  }
}

export class FakeMediaStream {
  private readonly tracks: FakeTrack[] = [];

  addTrack(track: FakeTrack): void {
    this.tracks.push(track);
  }

  getTracks(): FakeTrack[] {
    return [...this.tracks];
  }
}

export class FakeSender {
  track: FakeTrack | null = null;
  replaceTrackCalls = 0;
  /** Makes the next replaceTrack reject with this error. */
  rejectNextReplaceTrack: unknown = null;

  async replaceTrack(track: FakeTrack | null): Promise<void> {
    this.replaceTrackCalls += 1;
    if (this.rejectNextReplaceTrack !== null) {
      const error = this.rejectNextReplaceTrack;
      this.rejectNextReplaceTrack = null;
      throw error;
    }
    this.track = track;
  }
}

export class FakeTransceiver {
  mid: string | null = null;
  currentDirection: RTCRtpTransceiverDirection | null = null;
  readonly sender = new FakeSender();
  readonly receiver: { track: FakeTrack };
  private value: RTCRtpTransceiverDirection;

  constructor(
    private readonly pc: FakePeerConnection,
    kind: MediaKind,
    direction: RTCRtpTransceiverDirection,
  ) {
    this.receiver = { track: new FakeTrack(kind) };
    this.value = direction;
  }

  get direction(): RTCRtpTransceiverDirection {
    return this.value;
  }

  set direction(direction: RTCRtpTransceiverDirection) {
    if (direction !== this.value) {
      this.value = direction;
      this.pc.updateNegotiationNeeded();
    }
  }

  get kind(): MediaKind {
    return this.receiver.track.kind;
  }
}

interface MediaLine {
  kind: MediaKind;
  mid: string;
  direction: RTCRtpTransceiverDirection;
}

/** The fake SDP: one "m=<kind> <mid> <direction>" line per transceiver. */
function writeSdp(lines: MediaLine[], suffix: string): string {
  return [
    'v=0 fake',
    ...lines.map((l) => `m=${l.kind} ${l.mid} ${l.direction}`),
  ]
    .join('\n')
    .concat(suffix);
}

function readSdp(sdp: string): MediaLine[] {
  return sdp
    .split('\n')
    .filter((line) => line.startsWith('m='))
    .map((line) => {
      const [kind, mid, direction] = line.slice(2).split(' ');
      return {
        kind: kind as MediaKind,
        mid: mid ?? '',
        direction: direction as RTCRtpTransceiverDirection,
      };
    });
}

const sends = (d: RTCRtpTransceiverDirection) =>
  d === 'sendrecv' || d === 'sendonly';
const receives = (d: RTCRtpTransceiverDirection) =>
  d === 'sendrecv' || d === 'recvonly';

function directionOf(
  send: boolean,
  receive: boolean,
): RTCRtpTransceiverDirection {
  if (send && receive) return 'sendrecv';
  if (send) return 'sendonly';
  if (receive) return 'recvonly';
  return 'inactive';
}

/** What this side answers to a remote m-line, given its own direction. */
function answerDirection(
  remote: RTCRtpTransceiverDirection,
  local: RTCRtpTransceiverDirection,
): RTCRtpTransceiverDirection {
  return directionOf(
    sends(local) && receives(remote),
    receives(local) && sends(remote),
  );
}

/** The other side's view of a direction. */
function reverse(d: RTCRtpTransceiverDirection): RTCRtpTransceiverDirection {
  return directionOf(receives(d), sends(d));
}

function invalidState(message: string): DOMException {
  return new DOMException(message, 'InvalidStateError');
}

export class FakePeerConnection extends EventTarget {
  signalingState: RTCSignalingState = 'stable';
  connectionState: RTCPeerConnectionState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  readonly addedCandidates: RTCIceCandidateInit[] = [];
  /** Appended to every local SDP (to test the size limit). */
  sdpSuffix = '';
  /** Makes the next setRemoteDescription reject with this error. */
  rejectNextRemoteDescription: unknown = null;
  /** Makes every addIceCandidate reject with this error. */
  rejectCandidates: unknown = null;
  negotiationNeededCount = 0;
  closeCalls = 0;

  private readonly transceivers: FakeTransceiver[] = [];
  /** Direction last negotiated per transceiver, to tell if more is needed. */
  private readonly negotiated = new Map<
    FakeTransceiver,
    RTCRtpTransceiverDirection
  >();
  private negotiationCheckQueued = false;
  private readonly listeners = new Map<string, number>();

  constructor(readonly configuration: RTCConfiguration) {
    super();
  }

  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: AddEventListenerOptions | boolean,
  ): void {
    this.listeners.set(type, (this.listeners.get(type) ?? 0) + 1);
    super.addEventListener(type, listener, options);
  }

  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: EventListenerOptions | boolean,
  ): void {
    this.listeners.set(type, (this.listeners.get(type) ?? 0) - 1);
    super.removeEventListener(type, listener, options);
  }

  /** Listeners still attached, all types together. */
  get listenerCount(): number {
    let total = 0;
    for (const count of this.listeners.values()) {
      total += count;
    }
    return total;
  }

  addTransceiver(
    kind: MediaKind,
    init: RTCRtpTransceiverInit = {},
  ): FakeTransceiver {
    this.assertOpen();
    const transceiver = new FakeTransceiver(
      this,
      kind,
      init.direction ?? 'sendrecv',
    );
    this.transceivers.push(transceiver);
    this.updateNegotiationNeeded();
    return transceiver;
  }

  getTransceivers(): FakeTransceiver[] {
    return [...this.transceivers];
  }

  async setLocalDescription(): Promise<void> {
    this.assertOpen();
    await Promise.resolve();
    if (this.signalingState === 'have-remote-offer') {
      this.answer();
    } else {
      this.offer();
    }
  }

  async setRemoteDescription(
    description: RTCSessionDescriptionInit,
  ): Promise<void> {
    this.assertOpen();
    await Promise.resolve();
    if (this.rejectNextRemoteDescription !== null) {
      const error = this.rejectNextRemoteDescription;
      this.rejectNextRemoteDescription = null;
      throw error;
    }
    if (description.type === 'answer') {
      this.applyAnswer(description);
    } else {
      this.applyOffer(description);
    }
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    this.assertOpen();
    await Promise.resolve();
    if (this.remoteDescription === null) {
      throw invalidState('The remote description was null');
    }
    if (this.rejectCandidates !== null) {
      throw this.rejectCandidates;
    }
    this.addedCandidates.push(candidate);
  }

  close(): void {
    this.closeCalls += 1;
    this.signalingState = 'closed';
    this.connectionState = 'closed';
  }

  /** A local candidate found by ICE; null marks the end of gathering. */
  emitCandidate(init: RTCIceCandidateInit | null): void {
    const event = new Event('icecandidate') as Event & {
      candidate: { toJSON(): RTCIceCandidateInit } | null;
    };
    event.candidate = init === null ? null : { toJSON: () => ({ ...init }) };
    this.dispatchEvent(event);
  }

  setConnectionState(state: RTCPeerConnectionState): void {
    this.connectionState = state;
    this.dispatchEvent(new Event('connectionstatechange'));
  }

  /**
   * Queues the negotiationneeded check, as the browser does: once per
   * task, and only fired if the connection is stable and something is
   * still not negotiated when the check runs.
   */
  updateNegotiationNeeded(): void {
    if (this.negotiationCheckQueued) {
      return;
    }
    this.negotiationCheckQueued = true;
    queueMicrotask(() => {
      this.negotiationCheckQueued = false;
      if (
        this.signalingState !== 'stable' ||
        !this.transceivers.some(
          (t) => t.mid === null || this.negotiated.get(t) !== t.direction,
        )
      ) {
        return;
      }
      this.negotiationNeededCount += 1;
      this.dispatchEvent(new Event('negotiationneeded'));
    });
  }

  private offer(): void {
    this.transceivers.forEach((t, index) => {
      t.mid ??= String(index);
    });
    const lines = this.transceivers.map((t) => ({
      kind: t.kind,
      mid: t.mid ?? '',
      direction: t.direction,
    }));
    this.localDescription = {
      type: 'offer',
      sdp: writeSdp(lines, this.sdpSuffix),
    };
    this.signalingState = 'have-local-offer';
  }

  private answer(): void {
    const remote = readSdp(this.remoteDescription?.sdp ?? '');
    const lines = remote.map((line) => {
      const transceiver = this.transceivers.find((t) => t.mid === line.mid);
      const direction = transceiver
        ? answerDirection(line.direction, transceiver.direction)
        : 'inactive';
      if (transceiver) {
        transceiver.currentDirection = direction;
        this.negotiated.set(transceiver, transceiver.direction);
      }
      return { ...line, direction };
    });
    this.localDescription = {
      type: 'answer',
      sdp: writeSdp(lines, this.sdpSuffix),
    };
    this.signalingState = 'stable';
    this.updateNegotiationNeeded();
  }

  private applyOffer(description: RTCSessionDescriptionInit): void {
    if (this.signalingState === 'have-local-offer') {
      // Implicit rollback: the polite side's own offer is dropped.
      this.localDescription = null;
      this.signalingState = 'stable';
    }
    this.remoteDescription = description;
    for (const line of readSdp(description.sdp ?? '')) {
      let transceiver = this.transceivers.find((t) => t.mid === line.mid);
      if (!transceiver) {
        // Created by the remote offer: recvonly until the app says more.
        transceiver = new FakeTransceiver(this, line.kind, 'recvonly');
        transceiver.mid = line.mid;
        this.transceivers.push(transceiver);
      }
      if (sends(line.direction)) {
        this.fireTrack(transceiver);
      }
    }
    this.signalingState = 'have-remote-offer';
  }

  private applyAnswer(description: RTCSessionDescriptionInit): void {
    if (this.signalingState !== 'have-local-offer') {
      throw invalidState(
        `Cannot set a remote answer in state ${this.signalingState}`,
      );
    }
    this.remoteDescription = description;
    for (const line of readSdp(description.sdp ?? '')) {
      const transceiver = this.transceivers.find((t) => t.mid === line.mid);
      if (!transceiver) {
        continue;
      }
      transceiver.currentDirection = reverse(line.direction);
      this.negotiated.set(transceiver, transceiver.direction);
      if (sends(line.direction)) {
        this.fireTrack(transceiver);
      }
    }
    this.signalingState = 'stable';
    this.updateNegotiationNeeded();
  }

  private fireTrack(transceiver: FakeTransceiver): void {
    // No msid association with fixed transceivers: streams is empty.
    const event = new Event('track') as Event & {
      track: FakeTrack;
      transceiver: FakeTransceiver;
      streams: readonly unknown[];
    };
    event.track = transceiver.receiver.track;
    event.transceiver = transceiver;
    event.streams = [];
    this.dispatchEvent(event);
  }

  private assertOpen(): void {
    if (this.signalingState === 'closed') {
      throw invalidState('The RTCPeerConnection is closed');
    }
  }
}

/** Waits until every queued microtask and promise callback has run. */
export function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
