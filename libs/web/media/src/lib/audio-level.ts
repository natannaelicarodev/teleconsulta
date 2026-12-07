/** Quietest level shown, in dBFS. A quiet room sits around -60 dB. */
export const SILENCE_DB = -60;

/** Number of steps the meter shows (and announces). */
export const METER_STEPS = 10;

/** How often the accessible value (and React) may update: 4 Hz. */
export const LEVEL_INTERVAL_MS = 250;

/**
 * Microphone level from 0 to 1, from raw samples (-1 to 1).
 *
 * RMS (root mean square) is the average energy of the samples. It is
 * converted to dBFS (decibels relative to full scale: 0 dB is the loudest
 * a sample can be) because loudness is perceived on a log scale. The range
 * -60 dB (silence of a quiet room, shown as 0) to 0 dB (clipping, shown as
 * 1) is mapped linearly, so speech at a normal distance (about -30 to
 * -15 dB) fills the middle of the meter.
 */
export function computeRmsLevel(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i] ?? 0;
    sum += sample * sample;
  }
  const rms = Math.sqrt(sum / samples.length);
  if (rms === 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, (db - SILENCE_DB) / -SILENCE_DB));
}

/** Level (0 to 1) as a whole number of lit steps. */
export function levelToSteps(level: number, steps = METER_STEPS): number {
  return Math.min(steps, Math.max(0, Math.round(level * steps)));
}

/** The parts of AnalyserNode the meter uses. */
export interface AnalyserLike {
  fftSize: number;
  getFloatTimeDomainData(array: Float32Array<ArrayBuffer>): void;
  disconnect(): void;
}

/** The parts of AudioContext the meter uses. */
export interface AudioContextLike {
  readonly state: AudioContextState;
  createMediaStreamSource(stream: MediaStream): {
    connect(node: AnalyserLike): void;
    disconnect(): void;
  };
  createAnalyser(): AnalyserLike;
  resume(): Promise<void>;
  close(): Promise<void>;
  addEventListener(type: 'statechange', listener: () => void): void;
  removeEventListener(type: 'statechange', listener: () => void): void;
}

/** Frame scheduling, so tests can drive frames by hand. */
export interface FrameScheduler {
  request(callback: () => void): number;
  cancel(handle: number): void;
  now(): number;
}

export interface AudioLevelMeterOptions {
  /** Every animation frame: for drawing straight to the DOM. */
  onFrame?: (level: number) => void;
  /**
   * At most every `levelIntervalMs`, with the peak of the frames since the
   * last call (a short sound between two calls still shows): for React
   * and aria-valuenow.
   */
  onLevel?: (level: number) => void;
  /** True while the browser keeps audio suspended (no user gesture yet). */
  onSuspendedChange?: (suspended: boolean) => void;
  levelIntervalMs?: number;
  createContext?: () => AudioContextLike;
  scheduler?: FrameScheduler;
  /** Where a click or key press resumes a suspended context. */
  gestureTarget?: EventTarget;
}

export interface AudioLevelMeter {
  readonly suspended: boolean;
  /** Must run inside a user gesture (click, key press) to work. */
  resume(): Promise<void>;
  stop(): void;
}

/** Events that count as a user gesture for the autoplay rule. */
const GESTURES = ['click', 'keydown', 'touchend'] as const;

function defaultScheduler(): FrameScheduler {
  return {
    request: (callback) => requestAnimationFrame(callback),
    cancel: (handle) => cancelAnimationFrame(handle),
    now: () => performance.now(),
  };
}

/**
 * Reads the microphone level with the Web Audio API. An AnalyserNode gives
 * the latest samples on demand: nothing is recorded or kept.
 *
 * Browsers start an AudioContext "suspended" until the user interacts with
 * the page (autoplay rule), for example after a reload. Then the meter
 * reports `suspended`, and the first click or key press anywhere resumes
 * it; the UI can also offer a button that calls `resume()`.
 */
export function createAudioLevelMeter(
  stream: MediaStream,
  options: AudioLevelMeterOptions = {},
): AudioLevelMeter {
  const interval = options.levelIntervalMs ?? LEVEL_INTERVAL_MS;
  const scheduler = options.scheduler ?? defaultScheduler();
  const gestureTarget = options.gestureTarget ?? globalThis.document;
  const context = options.createContext
    ? options.createContext()
    : (new AudioContext() as unknown as AudioContextLike);

  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  let stopped = false;
  let frame: number | null = null;
  let lastLevelAt = -Infinity;
  let peak = 0;
  let suspended = context.state === 'suspended';

  function tick(): void {
    frame = null;
    if (stopped || suspended) return;
    analyser.getFloatTimeDomainData(samples);
    const level = computeRmsLevel(samples);
    options.onFrame?.(level);
    peak = Math.max(peak, level);
    const now = scheduler.now();
    if (now - lastLevelAt >= interval) {
      lastLevelAt = now;
      options.onLevel?.(peak);
      peak = 0;
    }
    frame = scheduler.request(tick);
  }

  function resumeFromGesture(): void {
    void resume();
  }

  function watchGestures(on: boolean): void {
    for (const type of GESTURES) {
      if (on) {
        gestureTarget?.addEventListener(type, resumeFromGesture, true);
      } else {
        gestureTarget?.removeEventListener(type, resumeFromGesture, true);
      }
    }
  }

  function handleStateChange(): void {
    if (stopped) return;
    const next = context.state === 'suspended';
    if (next === suspended) return;
    suspended = next;
    watchGestures(suspended);
    options.onSuspendedChange?.(suspended);
    if (!suspended && frame === null) frame = scheduler.request(tick);
  }

  async function resume(): Promise<void> {
    if (stopped || context.state !== 'suspended') return;
    try {
      await context.resume();
    } catch (error: unknown) {
      // Without a user gesture the browser may reject instead of waiting.
      // The meter stays suspended and the next gesture tries again.
      if (!(error instanceof Error)) throw error;
    }
    handleStateChange();
  }

  context.addEventListener('statechange', handleStateChange);
  if (suspended) {
    watchGestures(true);
    options.onSuspendedChange?.(true);
  } else {
    frame = scheduler.request(tick);
  }

  return {
    get suspended() {
      return suspended;
    },
    resume,
    stop() {
      if (stopped) return;
      stopped = true;
      if (frame !== null) scheduler.cancel(frame);
      frame = null;
      watchGestures(false);
      context.removeEventListener('statechange', handleStateChange);
      source.disconnect();
      analyser.disconnect();
      void context.close();
    },
  };
}
