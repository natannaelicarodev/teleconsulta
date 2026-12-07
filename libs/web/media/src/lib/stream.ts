import {
  classifyMediaError,
  type MediaResult,
  type MediaTarget,
} from './errors.js';
import { defaultMediaEnvironment, type MediaEnvironment } from './support.js';

export interface TrackRequest {
  deviceId?: string;
  /**
   * true: the device the user just picked, so fail if it is gone (`exact`).
   * false: a remembered device, so fall back to another one (`ideal`).
   */
  strict?: boolean;
}

/** `false` leaves that kind of track out of the stream. */
export interface MediaRequest {
  video: TrackRequest | false;
  audio: TrackRequest | false;
}

function trackConstraints(
  request: TrackRequest | false,
): boolean | MediaTrackConstraints {
  if (request === false) return false;
  if (request.deviceId === undefined) return true;
  return {
    deviceId: request.strict
      ? { exact: request.deviceId }
      : { ideal: request.deviceId },
  };
}

export function buildConstraints(
  request: MediaRequest,
): MediaStreamConstraints {
  return {
    video: trackConstraints(request.video),
    audio: trackConstraints(request.audio),
  };
}

export function targetOf(request: MediaRequest): MediaTarget {
  if (request.video !== false && request.audio === false) return 'camera';
  if (request.video === false && request.audio !== false) return 'microphone';
  return 'camera-and-microphone';
}

/**
 * Asks the browser for camera and/or microphone. Never throws: a denied
 * permission or a missing device comes back as `{ ok: false, error }`.
 */
export async function requestMediaStream(
  request: MediaRequest,
  env: MediaEnvironment = defaultMediaEnvironment(),
): Promise<MediaResult<MediaStream>> {
  if (env.isSecureContext !== true) {
    return { ok: false, error: { kind: 'insecure-context' } };
  }
  const getUserMedia = env.mediaDevices?.getUserMedia;
  if (typeof getUserMedia !== 'function') {
    return { ok: false, error: { kind: 'unsupported' } };
  }

  try {
    const stream = await getUserMedia.call(
      env.mediaDevices,
      buildConstraints(request),
    );
    return { ok: true, value: stream };
  } catch (error: unknown) {
    return { ok: false, error: classifyMediaError(error, targetOf(request)) };
  }
}

/** Stops every track, which turns off the camera light and frees the mic. */
export function stopStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * Calls `listener` when a track ends on its own: device unplugged,
 * permission revoked or the OS took the device. `track.stop()` does not
 * fire it. Returns a function that removes the listeners.
 */
export function onTrackEnded(
  stream: MediaStream,
  listener: (track: MediaStreamTrack) => void,
): () => void {
  const subscriptions = stream.getTracks().map((track) => {
    const handler = () => listener(track);
    track.addEventListener('ended', handler);
    return () => track.removeEventListener('ended', handler);
  });
  return () => subscriptions.forEach((unsubscribe) => unsubscribe());
}
