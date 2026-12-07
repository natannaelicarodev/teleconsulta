/**
 * The parts of `navigator.mediaDevices` this library uses. All optional:
 * old or embedded browsers may lack any of them.
 */
export interface MediaDevicesLike {
  getUserMedia?: MediaDevices['getUserMedia'];
  enumerateDevices?: MediaDevices['enumerateDevices'];
  addEventListener?: (type: 'devicechange', listener: () => void) => void;
  removeEventListener?: (type: 'devicechange', listener: () => void) => void;
}

/** Everything that touches the browser, so tests can pass a fake. */
export interface MediaEnvironment {
  mediaDevices?: MediaDevicesLike | undefined;
  isSecureContext?: boolean;
  /** Builds a stream from tracks. Defaults to `new MediaStream(tracks)`. */
  createStream?: (tracks: MediaStreamTrack[]) => MediaStream;
}

/** The browser's own environment. Tests pass a fake one instead. */
export function defaultMediaEnvironment(): MediaEnvironment {
  return {
    mediaDevices: globalThis.navigator?.mediaDevices,
    isSecureContext: globalThis.isSecureContext,
  };
}

export function createStream(
  tracks: MediaStreamTrack[],
  env: MediaEnvironment,
): MediaStream {
  return env.createStream ? env.createStream(tracks) : new MediaStream(tracks);
}

/**
 * getUserMedia only exists in secure contexts (https or localhost), and
 * older or embedded browsers may not have it at all.
 */
export function canRequestMedia(
  env: MediaEnvironment = defaultMediaEnvironment(),
): boolean {
  return (
    env.isSecureContext === true &&
    typeof env.mediaDevices?.getUserMedia === 'function'
  );
}
