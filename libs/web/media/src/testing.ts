// Test doubles for MediaStream and MediaStreamTrack, which Node and jsdom
// do not have. Imported as `@teleconsulta/media/testing`, only by tests.

/** Minimal MediaStreamTrack: an EventTarget with kind, stop() and end(). */
export class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live';
  stopCalls = 0;

  constructor(readonly kind: 'audio' | 'video') {
    super();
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
