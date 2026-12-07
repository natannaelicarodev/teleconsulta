import { classifyMediaError, type MediaError } from './errors.js';
import { stopStream } from './stream.js';
import {
  canRequestMedia,
  defaultMediaEnvironment,
  type MediaEnvironment,
} from './support.js';

/** The parts of HTMLAudioElement the loopback uses. */
export interface AudioOutputElement {
  srcObject: MediaProvider | null;
  play(): Promise<void>;
  pause(): void;
  /** Missing where the browser cannot choose the output device. */
  setSinkId?: (sinkId: string) => Promise<void>;
}

export type LoopbackError =
  /** Autoplay rule: play() needs a user gesture. */
  | { kind: 'playback-blocked' }
  /** The separate test capture could not be opened. */
  | { kind: 'capture-failed'; error: MediaError }
  /**
   * The test track or the call's track ended during the test, e.g. a
   * browser (iOS) that allows one capture per device at a time.
   */
  | { kind: 'interrupted' }
  /** stop() ran before start() finished. */
  | { kind: 'aborted' }
  | { kind: 'unknown'; name: string; message: string };

export type LoopbackResult = { ok: true } | { ok: false; error: LoopbackError };

/**
 * Whether this browser can send audio to a chosen output device
 * (`HTMLMediaElement.setSinkId`). Detected by feature, never by browser
 * name: Chromium and Firefox have it, Safari only in recent versions.
 */
export function supportsOutputSelection(
  prototype: object | undefined = globalThis.HTMLMediaElement?.prototype,
): boolean {
  return prototype !== undefined && 'setSinkId' in prototype;
}

/**
 * Sends the element's audio to `deviceId` ('' is the system default).
 * If that output is gone, falls back to the default: no error.
 */
export async function setOutputDevice(
  element: AudioOutputElement,
  deviceId: string,
): Promise<void> {
  if (!element.setSinkId) return;
  try {
    await element.setSinkId(deviceId);
  } catch (error: unknown) {
    // NotFoundError: the output was unplugged or its id changed.
    // The system default always exists, so that is the fallback.
    if (deviceId === '') throw error;
    await element.setSinkId('');
  }
}

export interface MicLoopback {
  /** Opens the test capture and plays it. Call from a user gesture. */
  start(): Promise<LoopbackResult>;
  /** Stops playback and the test capture. Safe to call at any time. */
  stop(): void;
  setOutputDevice(deviceId: string): Promise<void>;
}

export interface MicLoopbackOptions {
  env?: MediaEnvironment;
  /** An error after start() resolved (a track ended). */
  onInterrupted?: (error: LoopbackError) => void;
}

function toLoopbackError(error: unknown): LoopbackError {
  const name = error instanceof Error ? error.name : 'Error';
  const message = error instanceof Error ? error.message : String(error);
  return name === 'NotAllowedError'
    ? { kind: 'playback-blocked' }
    : { kind: 'unknown', name, message };
}

/**
 * Constraints of the test capture: the same device and the same noise
 * suppression and gain control as the call's track, without echo
 * cancellation. Chromium turns the other two off with it unless they are
 * asked for explicitly.
 */
export function testCaptureConstraints(
  source: MediaStreamTrack,
): MediaTrackConstraints {
  const settings = source.getSettings();
  return {
    ...(settings.deviceId ? { deviceId: { exact: settings.deviceId } } : {}),
    echoCancellation: false,
    noiseSuppression: settings.noiseSuppression ?? true,
    autoGainControl: settings.autoGainControl ?? true,
  };
}

/**
 * Microphone test: plays the microphone live to the speakers or
 * headphones so users hear themselves. Nothing is recorded.
 *
 * Echo cancellation takes the voice playing in the page for an echo and
 * cuts it, which makes the test sound worse than the call (where what
 * plays is the other person). Chromium ignores
 * `applyConstraints({ echoCancellation: false })` on a live track, so the
 * test opens a separate capture of the same microphone without it (ADR
 * 0006). The call's track is not touched. Without headphones the sound
 * returns to the microphone (feedback), which is why the UI warns.
 */
export function createMicLoopback(
  source: MediaStream,
  element: AudioOutputElement,
  options: MicLoopbackOptions = {},
): MicLoopback {
  const env = options.env ?? defaultMediaEnvironment();
  /** Bumped by start and stop: a late result of an old start is discarded. */
  let session = 0;
  let testStream: MediaStream | null = null;
  let unwatch: (() => void) | null = null;

  function release(): void {
    unwatch?.();
    unwatch = null;
    element.pause();
    element.srcObject = null;
    stopStream(testStream);
    testStream = null;
  }

  /** Either track ending stops the test for good: no automatic restart. */
  function watch(tracks: MediaStreamTrack[], mine: number): void {
    const handler = () => {
      if (mine !== session) return;
      session += 1;
      release();
      options.onInterrupted?.({ kind: 'interrupted' });
    };
    tracks.forEach((track) => track.addEventListener('ended', handler));
    unwatch = () =>
      tracks.forEach((track) => track.removeEventListener('ended', handler));
  }

  return {
    async start() {
      session += 1;
      const mine = session;
      release();
      const sourceTrack = source.getAudioTracks()[0];
      const mediaDevices = env.mediaDevices;
      if (
        !sourceTrack ||
        !canRequestMedia(env) ||
        !mediaDevices?.getUserMedia
      ) {
        return {
          ok: false,
          error: {
            kind: 'unknown',
            name: 'NoMicrophone',
            message: 'no live microphone to test',
          },
        };
      }

      let captured: MediaStream;
      try {
        captured = await mediaDevices.getUserMedia({
          audio: testCaptureConstraints(sourceTrack),
        });
      } catch (error: unknown) {
        if (mine !== session) return { ok: false, error: { kind: 'aborted' } };
        return {
          ok: false,
          error: {
            kind: 'capture-failed',
            error: classifyMediaError(error, 'microphone'),
          },
        };
      }
      if (mine !== session) {
        stopStream(captured);
        return { ok: false, error: { kind: 'aborted' } };
      }

      testStream = captured;
      watch([sourceTrack, ...captured.getTracks()], mine);
      element.srcObject = captured;
      try {
        await element.play();
        return { ok: true };
      } catch (error: unknown) {
        if (mine !== session) return { ok: false, error: { kind: 'aborted' } };
        session += 1;
        release();
        return { ok: false, error: toLoopbackError(error) };
      }
    },

    stop() {
      session += 1;
      release();
    },

    setOutputDevice: (deviceId) => setOutputDevice(element, deviceId),
  };
}
