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
  /** Plays the microphone to the output. Call from a user gesture. */
  start(): Promise<LoopbackResult>;
  stop(): void;
  setOutputDevice(deviceId: string): Promise<void>;
}

function toLoopbackError(error: unknown): LoopbackError {
  const name = error instanceof Error ? error.name : 'Error';
  const message = error instanceof Error ? error.message : String(error);
  return name === 'NotAllowedError'
    ? { kind: 'playback-blocked' }
    : { kind: 'unknown', name, message };
}

/**
 * Microphone test: plays the live microphone to the speakers or
 * headphones so users hear themselves. Nothing is recorded. Without
 * headphones the speaker sound returns to the microphone (feedback),
 * which is why the UI warns about it.
 */
export function createMicLoopback(
  stream: MediaStream,
  element: AudioOutputElement,
): MicLoopback {
  let playing = false;
  /** Bumped by start and stop, so a late play() rejection is ignored. */
  let session = 0;

  return {
    async start() {
      const mine = (session += 1);
      element.srcObject = stream;
      playing = true;
      try {
        await element.play();
        return { ok: true };
      } catch (error: unknown) {
        if (mine === session) {
          playing = false;
          element.srcObject = null;
        }
        // play() is also rejected with AbortError when stop() runs first.
        return { ok: false, error: toLoopbackError(error) };
      }
    },

    stop() {
      session += 1;
      if (!playing) return;
      playing = false;
      element.pause();
      element.srcObject = null;
    },

    setOutputDevice: (deviceId) => setOutputDevice(element, deviceId),
  };
}
