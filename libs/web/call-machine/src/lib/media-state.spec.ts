import { fakeStreamOf } from '../testing.js';
import { mediaStateOf, sameMediaState } from './media-state.js';

const camera = fakeStreamOf('video', 'camera');
const mic = fakeStreamOf('audio', 'mic');

const snapshot = (
  change: Partial<Parameters<typeof mediaStateOf>[0]> = {},
) => ({
  micOn: true,
  audioStream: mic,
  videoStream: camera,
  requesting: false,
  ...change,
});

describe('mediaStateOf', () => {
  it('says on for a live camera and an unmuted microphone', () => {
    expect(mediaStateOf(snapshot(), null)).toEqual({
      audio: true,
      video: true,
    });
  });

  it('says the microphone is off when muted or missing', () => {
    expect(mediaStateOf(snapshot({ micOn: false }), null).audio).toBe(false);
    expect(mediaStateOf(snapshot({ audioStream: null }), null).audio).toBe(
      false,
    );
  });

  it('says the camera is off when there is no camera track (off, failed, unplugged)', () => {
    expect(mediaStateOf(snapshot({ videoStream: null }), null).video).toBe(
      false,
    );
  });

  it('keeps the previous state while a getUserMedia is in progress (switching camera)', () => {
    const previous = { audio: true, video: true };
    expect(
      mediaStateOf(snapshot({ videoStream: null, requesting: true }), previous),
    ).toBe(previous);
  });

  it('without a previous state, reads the snapshot even while requesting', () => {
    expect(
      mediaStateOf(snapshot({ videoStream: null, requesting: true }), null),
    ).toEqual({ audio: true, video: false });
  });
});

describe('sameMediaState', () => {
  it('compares both fields, and null only equals null', () => {
    expect(
      sameMediaState(
        { audio: true, video: false },
        { audio: true, video: false },
      ),
    ).toBe(true);
    expect(
      sameMediaState(
        { audio: true, video: false },
        { audio: true, video: true },
      ),
    ).toBe(false);
    expect(sameMediaState(null, { audio: true, video: true })).toBe(false);
    expect(sameMediaState(null, null)).toBe(true);
  });
});
