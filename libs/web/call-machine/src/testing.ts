// Test doubles for the call machine. Imported as
// `@teleconsulta/call-machine/testing`, only by tests (this lib's and the
// web app's). The real peer session comes from libs/web/webrtc and stays
// out of the app: the app only passes these fakes in its tests.

import type {
  CallEndReason,
  ConsultationJoin,
  IceCandidate,
  MediaState,
  SessionDescription,
} from '@teleconsulta/contracts';
import type { LocalMedia, LocalMediaSnapshot } from '@teleconsulta/media';
import type {
  LocalTracks,
  PeerSession,
  PeerSessionOptions,
  PeerSignal,
} from '@teleconsulta/webrtc';
import type { PeerSessionFactory } from './lib/peer-actor.js';
import type {
  RequestResult,
  SignalingClient,
  SignalingClientEvent,
  SignalingClientListener,
  SignalingConnection,
} from './lib/signaling-client.js';

/** Lets pending promise callbacks run. */
export const settle = (): Promise<void> =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Lets pending promise callbacks run without a timer, so it also works
 * with fake timers.
 */
export async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
  }
}

interface PendingRequest {
  resolve(result: RequestResult): void;
}

type Request =
  | { type: 'admit' | 'deny'; consultationId: string }
  | { type: 'description'; description: SessionDescription }
  | { type: 'candidate'; candidate: IceCandidate }
  | { type: 'media-state'; state: MediaState }
  | { type: 'end-call'; duration: number; reason: CallEndReason };

/**
 * Signaling client double: the test plays the server. Requests stay
 * pending until answered, except signals (answered `ok` at once, unless
 * `signalResult` says otherwise).
 */
export class FakeSignalingClient implements SignalingClient {
  readonly joins: ConsultationJoin[] = [];
  readonly requests: Request[] = [];
  /** Every call in order, to check that call:end goes before close. */
  readonly log: string[] = [];
  signalResult: RequestResult = { ok: true };
  connection: SignalingConnection = 'idle';
  closeCalls = 0;
  private readonly pending = new Map<Request, PendingRequest>();
  private readonly listeners = new Set<SignalingClientListener>();

  join(request: ConsultationJoin): void {
    this.joins.push(request);
    this.log.push('join');
  }

  admit(consultationId: string): Promise<RequestResult> {
    return this.ask({ type: 'admit', consultationId });
  }

  deny(consultationId: string): Promise<RequestResult> {
    return this.ask({ type: 'deny', consultationId });
  }

  sendDescription(description: SessionDescription): Promise<RequestResult> {
    this.requests.push({ type: 'description', description });
    this.log.push('description');
    return Promise.resolve(this.signalResult);
  }

  sendCandidate(candidate: IceCandidate): Promise<RequestResult> {
    this.requests.push({ type: 'candidate', candidate });
    this.log.push('candidate');
    return Promise.resolve(this.signalResult);
  }

  sendMediaState(state: MediaState): Promise<RequestResult> {
    return this.ask({ type: 'media-state', state });
  }

  endCall(duration: number, reason: CallEndReason): Promise<RequestResult> {
    return this.ask({ type: 'end-call', duration, reason });
  }

  getConnection(): SignalingConnection {
    return this.connection;
  }

  on(listener: SignalingClientListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.closeCalls += 1;
    this.log.push('close');
  }

  // --- the test plays the server --------------------------------------------

  emit(event: SignalingClientEvent): void {
    for (const listener of [...this.listeners]) {
      listener(event);
    }
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  /** The requests of one type, in order. */
  sent<T extends Request['type']>(
    type: T,
  ): Array<Extract<Request, { type: T }>> {
    return this.requests.filter(
      (request): request is Extract<Request, { type: T }> =>
        request.type === type,
    );
  }

  /** Answers the oldest request of this type still waiting. */
  async answer(type: Request['type'], result: RequestResult): Promise<void> {
    const entry = [...this.pending].find(([request]) => request.type === type);
    if (!entry) {
      throw new Error(`no ${type} request is waiting`);
    }
    this.pending.delete(entry[0]);
    entry[1].resolve(result);
    await flushMicrotasks();
  }

  /** Answers the oldest admit or deny still waiting. */
  async answerDecision(result: RequestResult): Promise<void> {
    const entry = [...this.pending].find(
      ([request]) => request.type === 'admit' || request.type === 'deny',
    );
    if (!entry) {
      throw new Error('no decision is waiting');
    }
    this.pending.delete(entry[0]);
    entry[1].resolve(result);
    await flushMicrotasks();
  }

  private ask(request: Request): Promise<RequestResult> {
    this.requests.push(request);
    this.log.push(request.type);
    return new Promise((resolve) => this.pending.set(request, { resolve }));
  }
}

/** A PeerSession double that records what the machine asked of it. */
export class FakePeerSession implements PeerSession {
  startCalls = 0;
  closeCalls = 0;
  readonly signals: PeerSignal[] = [];
  readonly tracks: Array<Partial<LocalTracks>> = [];

  constructor(readonly options: PeerSessionOptions) {}

  start(): void {
    this.startCalls += 1;
  }

  handleSignal(signal: PeerSignal): Promise<void> {
    this.signals.push(signal);
    return Promise.resolve();
  }

  setLocalTracks(tracks: Partial<LocalTracks>): void {
    this.tracks.push(tracks);
  }

  close(): void {
    this.closeCalls += 1;
  }

  // --- the test plays the browser -------------------------------------------

  setState(state: RTCPeerConnectionState): void {
    this.options.onStateChange?.(state);
  }
}

/**
 * A factory of fake sessions, to pass as `createPeerSession`. `throws`
 * makes creation fail, like a browser without RTCPeerConnection.
 */
export function createFakePeerSessions(options: { throws?: boolean } = {}): {
  factory: PeerSessionFactory;
  sessions: FakePeerSession[];
  latest(): FakePeerSession;
} {
  const sessions: FakePeerSession[] = [];
  return {
    sessions,
    factory: (sessionOptions) => {
      if (options.throws) {
        throw new Error('RTCPeerConnection is not defined');
      }
      const session = new FakePeerSession(sessionOptions);
      sessions.push(session);
      return session;
    },
    latest() {
      const session = sessions.at(-1);
      if (!session) {
        throw new Error('no peer session was created');
      }
      return session;
    },
  };
}

/** Stands in for a MediaStream with one track. */
export function fakeStreamOf(kind: 'audio' | 'video', id: string): MediaStream {
  const track = { kind, id } as unknown as MediaStreamTrack;
  return {
    id,
    getTracks: () => [track],
    getAudioTracks: () => (kind === 'audio' ? [track] : []),
    getVideoTracks: () => (kind === 'video' ? [track] : []),
  } as unknown as MediaStream;
}

/**
 * LocalMedia double: the test sets the snapshot. setMicOn and setCameraOn
 * change it like the real one (the camera stream goes away when off).
 */
export class FakeLocalMedia implements LocalMedia {
  private snapshot: LocalMediaSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly camera = fakeStreamOf('video', 'camera-1');
  stopCalls = 0;

  constructor() {
    this.snapshot = {
      running: true,
      cameraOn: true,
      micOn: true,
      stream: null,
      videoStream: this.camera,
      audioStream: fakeStreamOf('audio', 'mic-1'),
      selected: { camera: 'camera-1', microphone: 'mic-1' },
      devices: null,
      missing: { camera: false, microphone: false },
      requesting: false,
      errors: { camera: null, microphone: null },
    };
  }

  getSnapshot = (): LocalMediaSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): void {
    // Already running: the snapshot starts with both devices.
  }

  stop(): void {
    this.stopCalls += 1;
  }

  setCameraOn(on: boolean): void {
    this.update({ cameraOn: on, videoStream: on ? this.camera : null });
  }

  setMicOn(on: boolean): void {
    this.update({ micOn: on });
  }

  retry(): void {
    // Nothing to retry in the double.
  }

  selectDevice(): void {
    // Tests drive device switches with update().
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  /** Changes the snapshot and notifies, like the real reconciliation loop. */
  update(change: Partial<LocalMediaSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
