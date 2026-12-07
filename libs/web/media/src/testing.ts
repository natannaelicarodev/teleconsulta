// Test doubles for MediaStream and MediaStreamTrack, which Node and jsdom
// do not have. Imported as `@teleconsulta/media/testing`, only by tests.

/** Minimal MediaStreamTrack: an EventTarget with kind, stop() and end(). */
export class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live';
  enabled = true;
  stopCalls = 0;

  constructor(
    readonly kind: 'audio' | 'video',
    readonly deviceId = '',
  ) {
    super();
  }

  getSettings(): MediaTrackSettings {
    return { deviceId: this.deviceId };
  }

  stop(): void {
    this.stopCalls += 1;
    this.readyState = 'ended';
  }

  /** What the browser does when the device goes away (not on stop()). */
  end(): void {
    this.readyState = 'ended';
    this.dispatchEvent(new Event('ended'));
  }
}

export function fakeStream(...tracks: FakeTrack[]): MediaStream {
  return {
    getTracks: () => [...tracks],
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  } as unknown as MediaStream;
}

export function tracksOf(stream: MediaStream): FakeTrack[] {
  return stream.getTracks() as unknown as FakeTrack[];
}

/** A promise plus the functions that settle it, to control timing in tests. */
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

/** DOMException-like error, as getUserMedia rejects with. */
export function mediaError(name: string, message = ''): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/** Resolves after pending promise callbacks (microtasks) have run. */
export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export interface FakeGetUserMediaCall {
  constraints: MediaStreamConstraints;
  settled: boolean;
  /**
   * Resolves with one fake track per requested kind. `devices` forces
   * which device is delivered, like a browser that ignores an `ideal`.
   */
  grant(devices?: { video?: string; audio?: string }): MediaStream;
  /** Rejects with an error of this name (e.g. NotAllowedError). */
  deny(name: string): void;
}

export interface FakeMediaEnvOptions {
  cameras?: number;
  microphones?: number;
  /** Audio outputs listed by enumerateDevices (default 0). */
  outputs?: number;
  /** enumerateDevices rejects. */
  enumerateFails?: boolean;
  isSecureContext?: boolean;
}

/**
 * A whole fake browser media environment: devices, devicechange and a
 * getUserMedia whose calls the test settles by hand, in any order.
 * Tracks how many calls are in flight at once (`maxInFlight`).
 */
export function createFakeMediaEnv(options: FakeMediaEnvOptions = {}) {
  let cameras = options.cameras ?? 1;
  let microphones = options.microphones ?? 1;
  let inFlight = 0;
  let maxInFlight = 0;
  const calls: FakeGetUserMediaCall[] = [];
  const deviceListeners = new Set<() => void>();

  const info = (kind: MediaDeviceKind, index: number) =>
    ({
      deviceId: `${kind}-${index}`,
      groupId: '',
      kind,
      label: `${kind} ${index}`,
      toJSON: () => ({}),
    }) as MediaDeviceInfo;

  /**
   * The device a grant uses: the requested deviceId (exact or ideal) if it
   * exists, else the first one, like a browser with an unmet "ideal".
   */
  const pick = (
    kind: MediaDeviceKind,
    count: number,
    constraint: boolean | MediaTrackConstraints,
  ): string => {
    const ids = Array.from({ length: count }, (_, i) => `${kind}-${i}`);
    const wanted =
      typeof constraint === 'object' &&
      typeof constraint.deviceId === 'object' &&
      !Array.isArray(constraint.deviceId)
        ? (constraint.deviceId.exact ?? constraint.deviceId.ideal)
        : undefined;
    return typeof wanted === 'string' && ids.includes(wanted)
      ? wanted
      : (ids[0] ?? `${kind}-none`);
  };

  const createStream = (tracks: MediaStreamTrack[]) =>
    fakeStream(...(tracks as unknown as FakeTrack[]));

  const getUserMedia = (constraints?: MediaStreamConstraints) => {
    const pending = deferred<MediaStream>();
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const call: FakeGetUserMediaCall = {
      constraints: constraints ?? {},
      settled: false,
      grant(devices) {
        const tracks: FakeTrack[] = [];
        if (call.constraints.video) {
          tracks.push(
            new FakeTrack(
              'video',
              devices?.video ??
                pick('videoinput', cameras, call.constraints.video),
            ),
          );
        }
        if (call.constraints.audio) {
          tracks.push(
            new FakeTrack(
              'audio',
              devices?.audio ??
                pick('audioinput', microphones, call.constraints.audio),
            ),
          );
        }
        const stream = fakeStream(...tracks);
        call.settled = true;
        inFlight -= 1;
        pending.resolve(stream);
        return stream;
      },
      deny(name) {
        call.settled = true;
        inFlight -= 1;
        pending.reject(mediaError(name));
      },
    };
    calls.push(call);
    return pending.promise;
  };

  const env = {
    isSecureContext: options.isSecureContext ?? true,
    createStream,
    mediaDevices: {
      getUserMedia,
      enumerateDevices: () =>
        options.enumerateFails
          ? Promise.reject(mediaError('NotSupportedError'))
          : Promise.resolve([
              ...Array.from({ length: cameras }, (_, i) =>
                info('videoinput', i),
              ),
              ...Array.from({ length: microphones }, (_, i) =>
                info('audioinput', i),
              ),
              ...Array.from({ length: options.outputs ?? 0 }, (_, i) =>
                info('audiooutput', i),
              ),
            ]),
      addEventListener: (_type: 'devicechange', listener: () => void) =>
        deviceListeners.add(listener),
      removeEventListener: (_type: 'devicechange', listener: () => void) =>
        deviceListeners.delete(listener),
    },
  };

  return {
    env,
    calls,
    get maxInFlight() {
      return maxInFlight;
    },
    /** Calls not yet granted or denied. */
    pending: () => calls.filter((call) => !call.settled),
    /** Plugs or unplugs devices and fires devicechange. */
    setDevices(next: { cameras?: number; microphones?: number }) {
      cameras = next.cameras ?? cameras;
      microphones = next.microphones ?? microphones;
      deviceListeners.forEach((listener) => listener());
    },
    deviceListenerCount: () => deviceListeners.size,
  };
}

/** AnalyserNode that returns whatever samples the test sets. */
export class FakeAnalyser {
  fftSize = 2048;
  samples: number[] = [];
  disconnected = false;

  getFloatTimeDomainData(array: Float32Array<ArrayBuffer>): void {
    array.fill(0);
    array.set(this.samples.slice(0, array.length));
  }

  disconnect(): void {
    this.disconnected = true;
  }
}

/**
 * AudioContext with a settable state. `resume()` only works when
 * `gestureAllowed` is true, like a browser applying the autoplay rule.
 */
export class FakeAudioContext extends EventTarget {
  state: AudioContextState;
  readonly analyser = new FakeAnalyser();
  sources: MediaStream[] = [];
  sourceDisconnected = false;
  closeCalls = 0;
  resumeCalls = 0;
  gestureAllowed = false;

  constructor(state: AudioContextState = 'running') {
    super();
    this.state = state;
  }

  createMediaStreamSource(stream: MediaStream) {
    this.sources.push(stream);
    return {
      connect: () => undefined,
      disconnect: () => {
        this.sourceDisconnected = true;
      },
    };
  }

  createAnalyser(): FakeAnalyser {
    return this.analyser;
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.gestureAllowed && this.state === 'suspended') {
      this.setState('running');
    }
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCalls += 1;
    this.setState('closed');
    return Promise.resolve();
  }

  /** Changes state and fires statechange, as the browser does. */
  setState(state: AudioContextState): void {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

/** requestAnimationFrame by hand: `frame()` runs the pending callbacks. */
export function createFakeScheduler() {
  let time = 0;
  let nextHandle = 1;
  const callbacks = new Map<number, () => void>();
  return {
    request(callback: () => void): number {
      const handle = nextHandle;
      nextHandle += 1;
      callbacks.set(handle, callback);
      return handle;
    },
    cancel(handle: number): void {
      callbacks.delete(handle);
    },
    now: () => time,
    /** Advances the clock and runs one animation frame. */
    frame(ms = 16): void {
      time += ms;
      const due = [...callbacks.values()];
      callbacks.clear();
      due.forEach((callback) => callback());
    },
    get pendingFrames() {
      return callbacks.size;
    },
  };
}

/** HTMLAudioElement stand-in; `playError` makes play() reject. */
export class FakeAudioElement {
  srcObject: MediaProvider | null = null;
  paused = true;
  sinkId = '';
  playError: string | null = null;
  /** Output ids setSinkId rejects with NotFoundError. */
  missingSinks = new Set<string>();

  play(): Promise<void> {
    if (this.playError) return Promise.reject(mediaError(this.playError));
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  setSinkId(sinkId: string): Promise<void> {
    if (this.missingSinks.has(sinkId)) {
      return Promise.reject(mediaError('NotFoundError'));
    }
    this.sinkId = sinkId;
    return Promise.resolve();
  }
}
