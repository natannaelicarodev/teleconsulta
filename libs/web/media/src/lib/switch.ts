import type { MediaError } from './errors.js';
import { requestMediaStream, type TrackRequest } from './stream.js';
import {
  createStream,
  defaultMediaEnvironment,
  type MediaEnvironment,
} from './support.js';

export type MediaKind = 'video' | 'audio';

export interface StreamChange {
  kind: MediaKind;
  /** `false` turns that kind off; otherwise asks for a (new) device. */
  track: TrackRequest | false;
}

/**
 * A switch can fail halfway: the other kind's track stays live. So the
 * result always carries the stream to keep using, plus the error, if any.
 */
export interface SwitchResult {
  stream: MediaStream | null;
  error: MediaError | null;
}

/**
 * Replaces (or removes) only the tracks of one kind, leaving the other
 * kind untouched: turning the camera off does not restart the microphone.
 *
 * The old tracks of that kind are stopped BEFORE asking for new ones.
 * iOS Safari allows one capture per kind; asking first would fail or end
 * the old track anyway.
 */
export async function switchMediaStream(
  current: MediaStream | null,
  change: StreamChange,
  env: MediaEnvironment = defaultMediaEnvironment(),
): Promise<SwitchResult> {
  const tracks = current?.getTracks() ?? [];
  const kept = tracks.filter(
    (track) => track.kind !== change.kind && track.readyState === 'live',
  );
  tracks
    .filter((track) => track.kind === change.kind)
    .forEach((track) => track.stop());

  const streamOf = (list: MediaStreamTrack[]) =>
    list.length > 0 ? createStream(list, env) : null;

  if (change.track === false) {
    return { stream: streamOf(kept), error: null };
  }

  const result = await requestMediaStream(
    change.kind === 'video'
      ? { video: change.track, audio: false }
      : { video: false, audio: change.track },
    env,
  );
  if (!result.ok) {
    return { stream: streamOf(kept), error: result.error };
  }
  return {
    stream: streamOf([...kept, ...result.value.getTracks()]),
    error: null,
  };
}
