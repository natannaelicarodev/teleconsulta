import type { MediaState } from '@teleconsulta/contracts';
import type { LocalMediaSnapshot } from '@teleconsulta/media';

type MediaStateSource = Pick<
  LocalMediaSnapshot,
  'micOn' | 'audioStream' | 'videoStream' | 'requesting'
>;

/**
 * What this side tells the other one with `media:state` (ADR 0012): the
 * media as it really is, not only what the buttons say. A camera that
 * failed or was unplugged is off; a microphone that is muted or missing is
 * off.
 *
 * While a getUserMedia is in progress (switching camera, turning it back
 * on) the camera track may be gone for a moment: the previous state is
 * kept, so the other side never sees a "camera off" that lasted a few
 * hundred milliseconds.
 */
export function mediaStateOf(
  snapshot: MediaStateSource,
  previous: MediaState | null,
): MediaState {
  if (snapshot.requesting && previous !== null) {
    return previous;
  }
  return {
    audio: snapshot.micOn && snapshot.audioStream !== null,
    video: snapshot.videoStream !== null,
  };
}

export function sameMediaState(
  a: MediaState | null,
  b: MediaState | null,
): boolean {
  return a?.audio === b?.audio && a?.video === b?.video;
}
