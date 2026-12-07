import { listDevices, onDeviceChange, type DeviceLists } from './devices.js';
import type { MediaError } from './errors.js';
import { resolveDeviceChoice, type DevicePreference } from './preference.js';
import { requestMediaStream, stopStream, type TrackRequest } from './stream.js';
import { switchMediaStream, type MediaKind } from './switch.js';
import {
  createStream,
  defaultMediaEnvironment,
  type MediaEnvironment,
} from './support.js';

/**
 * Immutable view of the local media. The same object is returned until
 * something changes, as useSyncExternalStore requires.
 */
export interface LocalMediaSnapshot {
  readonly running: boolean;
  /** What the user asked for (the camera may still be missing). */
  readonly cameraOn: boolean;
  /**
   * false = muted. The microphone track stays live with
   * `enabled = false`; the audio device is not closed (ADR 0007).
   */
  readonly micOn: boolean;
  /** All live tracks, or null when there are none. */
  readonly stream: MediaStream | null;
  /**
   * Only the camera track. A new object only when the camera track
   * changes, so a <video> is not reloaded when the microphone toggles.
   */
  readonly videoStream: MediaStream | null;
  /**
   * Only the microphone track. A new object exactly when the microphone
   * track changes (acquired, other device, track ended): consumers such as
   * a level meter compare references to know they must reconnect.
   * Muting does not change it; read `micOn` (a muted track carries
   * silence, so show "Microfone mudo" instead of an empty meter).
   */
  readonly audioStream: MediaStream | null;
  /** deviceId of the live camera and microphone tracks. */
  readonly selected: Readonly<{
    camera: string | null;
    microphone: string | null;
  }>;
  /** null until listed, or when the browser cannot list devices. */
  readonly devices: DeviceLists | null;
  /** The browser listed no device of this kind. Informational, not an error. */
  readonly missing: Readonly<{ camera: boolean; microphone: boolean }>;
  /** A getUserMedia call is in progress. */
  readonly requesting: boolean;
  /**
   * Last failure per device. While set, that device is not requested
   * again until the user acts (retry, toggle) or a device is plugged in.
   * A failed request for both devices sets the same object in both.
   */
  readonly errors: Readonly<{
    camera: MediaError | null;
    microphone: MediaError | null;
  }>;
}

export interface LocalMedia {
  getSnapshot(): LocalMediaSnapshot;
  /** Returns the unsubscribe function. Stable reference. */
  subscribe(listener: () => void): () => void;
  /** Starts acquiring. Calling start after stop works (React StrictMode). */
  start(): void;
  /** Stops every track; a request that resolves later is stopped too. */
  stop(): void;
  /** Off stops the camera track, so the camera light goes out. */
  setCameraOn(on: boolean): void;
  /**
   * Mute or unmute with `track.enabled`: no getUserMedia, no stop().
   * Opening and closing an audio device can make the OS reset other USB
   * devices, such as the webcam (ADR 0007).
   */
  setMicOn(on: boolean): void;
  /** Clears the errors and tries again. */
  retry(): void;
  /**
   * Switches to the device the user picked (`exact`): only that kind of
   * track is replaced, and the microphone keeps its mute state.
   */
  selectDevice(slot: DeviceSlot, deviceId: string): void;
}

export type DeviceSlot = 'camera' | 'microphone';

export interface LocalMediaOptions {
  /**
   * Devices remembered from a previous visit. Asked with `ideal` (a
   * missing device falls back to another), then matched by label once
   * labels are visible, in case the browser changed the ids.
   */
  preference?: DevicePreference;
}

/** The device wanted for one kind; null means the browser default. */
interface DeviceTarget {
  deviceId: string;
  /**
   * User's explicit choice (always `exact`, an error if it fails) or a
   * remembered one (`ideal`, then one `exact` try that falls back to the
   * default if it fails).
   */
  strict: boolean;
  /**
   * Set once an `exact` request for it was made. If the browser still
   * gives another device, the loop accepts it instead of asking forever.
   */
  attempted: boolean;
}

const KIND_OF_SLOT: Record<DeviceSlot, MediaKind> = {
  camera: 'video',
  microphone: 'audio',
};

type Step =
  | { type: 'list' }
  | { type: 'request-both' }
  | { type: 'enable'; kind: MediaKind }
  | { type: 'disable'; kind: MediaKind };

const KINDS: readonly MediaKind[] = ['video', 'audio'];

/** Errors a newly plugged-in device can fix. */
const FIXED_BY_DEVICE_CHANGE = new Set<MediaError['kind']>([
  'no-device',
  'device-not-found',
]);

/**
 * Local camera and microphone as a reconciliation loop (ADR 0006).
 *
 * The user's actions only change the *desired* state (camera on/off).
 * The microphone is always wanted; muting it only flips `enabled`.
 * One async worker compares the desired state with the *actual* tracks and
 * takes one step at a time until they match. Because each step reads the
 * desired state when it starts, the last click wins, and there is never
 * more than one getUserMedia in flight.
 */
export function createLocalMedia(
  env: MediaEnvironment = defaultMediaEnvironment(),
  options: LocalMediaOptions = {},
): LocalMedia {
  const preference = options.preference ?? {};
  const remembered = (deviceId: string | undefined): DeviceTarget | null =>
    deviceId ? { deviceId, strict: false, attempted: false } : null;
  const targets: Record<MediaKind, DeviceTarget | null> = {
    video: remembered(preference.videoInputId),
    audio: remembered(preference.audioInputId),
  };
  /** The preference is matched by label once, when labels first show up. */
  let preferenceResolved = false;
  const listeners = new Set<() => void>();
  const wanted: Record<MediaKind, boolean> = { video: true, audio: true };
  const errors: Record<MediaKind, MediaError | null> = {
    video: null,
    audio: null,
  };
  const trackListeners = new Map<MediaStreamTrack, () => void>();

  let running = false;
  /** Applied to every microphone track, including recovered ones. */
  let muted = false;
  /** Bumped by start/stop; a step that finishes in an old one is discarded. */
  let generation = 0;
  let working = false;
  let requesting = false;
  let stream: MediaStream | null = null;
  let devices: DeviceLists | null = null;
  let devicesStale = true;
  let unsubscribeDeviceChange: (() => void) | null = null;
  const cached: Record<
    MediaKind,
    { track: MediaStreamTrack | null; stream: MediaStream | null }
  > = {
    video: { track: null, stream: null },
    audio: { track: null, stream: null },
  };

  let snapshot = buildSnapshot();

  function liveTrack(kind: MediaKind): MediaStreamTrack | null {
    return (
      stream
        ?.getTracks()
        .find((track) => track.kind === kind && track.readyState === 'live') ??
      null
    );
  }

  function deviceIdOf(track: MediaStreamTrack | null): string | null {
    return track?.getSettings().deviceId ?? null;
  }

  function inputsOf(kind: MediaKind) {
    if (devices === null) return null;
    return kind === 'video' ? devices.videoInputs : devices.audioInputs;
  }

  /**
   * The wanted device, unless the list (with labels, so with real ids)
   * shows it is gone: then the browser default.
   */
  function targetFor(kind: MediaKind): DeviceTarget | null {
    const target = targets[kind];
    const list = inputsOf(kind);
    if (!target || !list || !devices?.hasLabels) return target;
    return list.some((d) => d.deviceId === target.deviceId) ? target : null;
  }

  /**
   * A remembered device is asked with `ideal` in the request for both (a
   * failing `exact` there would cost the other device too) and before the
   * list shows it exists. Chromium ignores an `ideal` deviceId, so a
   * single-kind request asks for it with `exact` once the list confirms it.
   */
  function trackRequest(kind: MediaKind, allowExact: boolean): TrackRequest {
    const target = targetFor(kind);
    if (!target) return {};
    const exact = target.strict || (allowExact && devices?.hasLabels === true);
    if (exact) target.attempted = true;
    return { deviceId: target.deviceId, strict: exact };
  }

  /**
   * Live track on another device than the wanted one, not yet asked with
   * `exact`. Only once the list has labels: before that, ids may be fake.
   */
  function onWrongDevice(kind: MediaKind): boolean {
    const target = targetFor(kind);
    const track = liveTrack(kind);
    if (!devices?.hasLabels || !target || target.attempted) return false;
    if (!track || !wanted[kind]) return false;
    const actual = deviceIdOf(track);
    return actual !== null && actual !== target.deviceId;
  }

  /** Matches the remembered devices by id or label, once labels exist. */
  function resolvePreference(): void {
    if (preferenceResolved || !devices?.hasLabels) return;
    preferenceResolved = true;
    const choice = resolveDeviceChoice(preference, devices);
    const found: Record<MediaKind, string | null> = {
      video: choice.videoInputId,
      audio: choice.audioInputId,
    };
    for (const kind of KINDS) {
      const id = found[kind];
      const current = targets[kind];
      if (id === null || current?.strict) continue;
      if (current?.deviceId !== id) {
        targets[kind] = { deviceId: id, strict: false, attempted: false };
      }
    }
  }

  function isMissing(kind: MediaKind): boolean {
    if (devices === null) return false;
    const list = kind === 'video' ? devices.videoInputs : devices.audioInputs;
    return list.length === 0;
  }

  /** One stream per track, reused while the track is the same. */
  function streamFor(kind: MediaKind): MediaStream | null {
    const track = liveTrack(kind);
    if (track !== cached[kind].track) {
      cached[kind] = {
        track,
        stream: track ? createStream([track], env) : null,
      };
    }
    return cached[kind].stream;
  }

  function buildSnapshot(): LocalMediaSnapshot {
    return Object.freeze({
      running,
      cameraOn: wanted.video,
      micOn: !muted,
      stream,
      videoStream: streamFor('video'),
      audioStream: streamFor('audio'),
      selected: Object.freeze({
        camera: deviceIdOf(liveTrack('video')),
        microphone: deviceIdOf(liveTrack('audio')),
      }),
      devices,
      missing: Object.freeze({
        camera: isMissing('video'),
        microphone: isMissing('audio'),
      }),
      requesting,
      errors: Object.freeze({ camera: errors.video, microphone: errors.audio }),
    });
  }

  function emit(): void {
    snapshot = buildSnapshot();
    listeners.forEach((listener) => listener());
  }

  /** Replaces the stream, keeping only live tracks and their listeners. */
  function setStream(next: MediaStream | null): void {
    const tracks = next?.getTracks() ?? [];
    const live = tracks.filter((track) => track.readyState === 'live');
    stream =
      live.length === 0
        ? null
        : live.length === tracks.length
          ? next
          : createStream(live, env);

    for (const [track, unsubscribe] of trackListeners) {
      if (!live.includes(track)) {
        unsubscribe();
        trackListeners.delete(track);
      }
    }
    applyMute();
    for (const track of live) {
      if (trackListeners.has(track)) continue;
      const handler = () => handleTrackEnded(track);
      track.addEventListener('ended', handler);
      trackListeners.set(track, () =>
        track.removeEventListener('ended', handler),
      );
    }
  }

  function applyMute(): void {
    stream
      ?.getTracks()
      .filter((track) => track.kind === 'audio')
      .forEach((track) => {
        track.enabled = !muted;
      });
  }

  /**
   * A track ended by itself (unplugged, permission revoked). Dropping it
   * makes the loop request that device once. If that request fails, the
   * error blocks further automatic requests: no retry loop.
   */
  function handleTrackEnded(track: MediaStreamTrack): void {
    if (!running) return;
    const remaining = stream?.getTracks().filter((t) => t !== track) ?? [];
    setStream(remaining.length > 0 ? createStream(remaining, env) : null);
    emit();
    pump();
  }

  function handleDeviceChange(): void {
    if (!running) return;
    devicesStale = true;
    for (const kind of KINDS) {
      const error = errors[kind];
      if (error && FIXED_BY_DEVICE_CHANGE.has(error.kind)) errors[kind] = null;
    }
    emit();
    pump();
  }

  function needs(kind: MediaKind): boolean {
    return (
      wanted[kind] &&
      !isMissing(kind) &&
      errors[kind] === null &&
      liveTrack(kind) === null
    );
  }

  function nextStep(): Step | null {
    if (!running) return null;
    if (devicesStale) return { type: 'list' };
    for (const kind of KINDS) {
      if (!wanted[kind] && liveTrack(kind)) return { type: 'disable', kind };
    }
    // Both at once: the browser shows a single permission prompt.
    if (needs('video') && needs('audio')) return { type: 'request-both' };
    for (const kind of KINDS) {
      if (needs(kind)) return { type: 'enable', kind };
    }
    // Switch a live track to the wanted device (choice or preference).
    for (const kind of KINDS) {
      if (onWrongDevice(kind)) return { type: 'enable', kind };
    }
    return null;
  }

  /** Sets an error for a kind a successful request still did not deliver. */
  function requireTrack(kind: MediaKind): void {
    if (liveTrack(kind) === null) {
      errors[kind] = {
        kind: 'unknown',
        name: 'MissingTrack',
        message: `getUserMedia returned no ${kind} track`,
      };
    }
  }

  async function perform(step: Step, stepGeneration: number): Promise<void> {
    const stale = () => stepGeneration !== generation;

    switch (step.type) {
      case 'list': {
        devicesStale = false;
        const result = await listDevices(env);
        if (stale()) return;
        // Cannot list: assume both exist and let getUserMedia decide.
        devices = result.ok ? result.value : null;
        resolvePreference();
        emit();
        return;
      }

      case 'request-both': {
        requesting = true;
        emit();
        const result = await requestMediaStream(
          {
            video: trackRequest('video', false),
            audio: trackRequest('audio', false),
          },
          env,
        );
        if (stale()) {
          if (result.ok) stopStream(result.value);
          return;
        }
        requesting = false;
        if (result.ok) {
          setStream(result.value);
          KINDS.forEach(requireTrack);
          devicesStale = true; // labels are visible after permission
        } else {
          errors.video = result.error;
          errors.audio = result.error;
        }
        emit();
        return;
      }

      case 'enable':
      case 'disable': {
        const turningOn = step.type === 'enable';
        if (turningOn) {
          requesting = true;
          emit();
        }
        const target = turningOn ? targets[step.kind] : null;
        const result = await switchMediaStream(
          stream,
          {
            kind: step.kind,
            track: turningOn ? trackRequest(step.kind, true) : false,
          },
          env,
        );
        if (stale()) {
          stopStream(result.stream);
          return;
        }
        requesting = false;
        setStream(result.stream);
        if (result.error && target && !target.strict) {
          // The remembered device failed: forget it for this session and
          // let the loop ask for the default. A denied permission stays,
          // since the default would be denied too.
          targets[step.kind] = null;
          if (result.error.kind === 'permission-denied') {
            errors[step.kind] = result.error;
          }
        } else if (result.error) {
          errors[step.kind] = result.error;
        } else if (turningOn) {
          requireTrack(step.kind);
          devicesStale = true;
        }
        emit();
        return;
      }
    }
  }

  /** Runs the loop unless it is already running. */
  function pump(): void {
    if (working) return;
    working = true;
    void (async () => {
      try {
        for (let step = nextStep(); step; step = nextStep()) {
          await perform(step, generation);
        }
      } finally {
        working = false;
      }
    })();
  }

  /**
   * A user action unblocks the device. A failed request for both does not
   * say which one failed, so its shared error unblocks both: turning the
   * camera off must let the microphone try alone.
   */
  function unblock(kind: MediaKind): void {
    if (errors.video !== null && errors.video === errors.audio) {
      errors.video = null;
      errors.audio = null;
    }
    errors[kind] = null;
  }

  function setWanted(kind: MediaKind, on: boolean): void {
    if (wanted[kind] === on && errors[kind] === null) return;
    wanted[kind] = on;
    unblock(kind);
    emit();
    pump();
  }

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      if (running) return;
      running = true;
      generation += 1;
      devicesStale = true;
      errors.video = null;
      errors.audio = null;
      // A request discarded by stop() must not count as tried.
      for (const kind of KINDS) {
        const target = targets[kind];
        if (target) target.attempted = false;
      }
      unsubscribeDeviceChange = onDeviceChange(handleDeviceChange, env);
      emit();
      pump();
    },

    stop() {
      if (!running) return;
      running = false;
      generation += 1;
      requesting = false;
      stopStream(stream);
      setStream(null);
      unsubscribeDeviceChange?.();
      unsubscribeDeviceChange = null;
      emit();
    },

    setCameraOn: (on) => setWanted('video', on),
    setMicOn(on) {
      if (muted === !on) return;
      muted = !on;
      applyMute();
      emit();
    },

    selectDevice(slot, deviceId) {
      const kind = KIND_OF_SLOT[slot];
      const current = targets[kind];
      if (
        current?.strict &&
        current.deviceId === deviceId &&
        deviceIdOf(liveTrack(kind)) === deviceId &&
        errors[kind] === null
      ) {
        return;
      }
      targets[kind] = { deviceId, strict: true, attempted: false };
      unblock(kind);
      emit();
      pump();
    },

    retry() {
      if (!running) return;
      errors.video = null;
      errors.audio = null;
      devicesStale = true;
      emit();
      pump();
    },
  };
}
