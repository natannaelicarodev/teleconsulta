import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  createAudioLevelMeter,
  createMicLoopback,
  levelToSteps,
  loadDevicePreference,
  resolveDeviceChoice,
  saveDevicePreference,
  setOutputDevice,
  supportsOutputSelection,
  type AudioLevelMeter,
  type AudioLevelMeterOptions,
  type LoopbackError,
  type MediaDeviceSummary,
  type MediaEnvironment,
} from '@teleconsulta/media';
import { useMediaEnvironment } from '@/features/devices/MediaEnvironmentProvider';

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface UseMicCheckOptions {
  /** The microphone stream; its reference changes only with the track. */
  audioStream: MediaStream | null;
  /** False when muted (track.enabled = false, ADR 0007). */
  micOn: boolean;
  /** Output devices once labels are known; null before that. */
  outputs: MediaDeviceSummary[] | null;
  storage?: PreferenceStorage;
  /** Test seams: fake AudioContext, frame scheduler, gesture target. */
  meterOptions?: Pick<
    AudioLevelMeterOptions,
    'createContext' | 'scheduler' | 'gestureTarget'
  >;
  /** Overrides feature detection (tests). */
  outputSupported?: boolean;
  /** Fake media environment for the test capture (tests). */
  env?: MediaEnvironment;
}

export interface MicCheck {
  /** 0..10, updated at most at 4 Hz: for aria-valuenow. */
  steps: number;
  /** The bar drawn every frame through this element's --mic-level. */
  visualRef: RefObject<HTMLDivElement | null>;
  /** The browser keeps audio suspended until a user gesture. */
  suspended: boolean;
  activateMeter: () => void;
  testing: boolean;
  toggleTest: () => void;
  error: LoopbackError | null;
  /** The <audio> element the loopback plays into. */
  audioRef: RefObject<HTMLAudioElement | null>;
  outputSupported: boolean;
  /** Chosen or remembered output; null means the system default. */
  outputId: string | null;
  selectOutput: (deviceId: string) => void;
}

/**
 * Microphone level meter and microphone test (live loopback, nothing
 * recorded). The logic lives in libs/web/media; this hook only ties its
 * lifetime to the screen: everything stops on unmount, when the
 * microphone is muted or lost, and restarts with a new microphone.
 */
export function useMicCheck(options: UseMicCheckOptions): MicCheck {
  const { audioStream, micOn, outputs } = options;
  const provided = useMediaEnvironment();
  const storage = options.storage ?? provided.storage;
  const meterOptions = options.meterOptions ?? provided.meterOptions;
  const forcedSupport = options.outputSupported ?? provided.outputSupported;
  const env = options.env ?? provided.media;
  const visualRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const meterRef = useRef<AudioLevelMeter | null>(null);
  const [steps, setSteps] = useState(0);
  const [suspended, setSuspended] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<LoopbackError | null>(null);
  const [outputSupported] = useState(
    () => forcedSupport ?? supportsOutputSelection(),
  );
  const [preference] = useState(() => loadDevicePreference(storage));
  const [chosenOutput, setChosenOutput] = useState<string | null>(null);

  // Muting ends the test; unmuting does not restart it by surprise.
  const [previousMicOn, setPreviousMicOn] = useState(micOn);
  if (micOn !== previousMicOn) {
    setPreviousMicOn(micOn);
    if (!micOn) setTesting(false);
  }

  // Test seams, read once.
  const meterOptionsRef = useRef(meterOptions);
  const envRef = useRef(env);

  useEffect(() => {
    if (!audioStream || !micOn) return;
    const meter = createAudioLevelMeter(audioStream, {
      ...meterOptionsRef.current,
      // Every frame, straight to the DOM: no React render at 60 Hz.
      onFrame: (level) =>
        visualRef.current?.style.setProperty('--mic-level', String(level)),
      onLevel: (level) => setSteps(levelToSteps(level)),
      onSuspendedChange: setSuspended,
    });
    meterRef.current = meter;
    setSuspended(meter.suspended);
    return () => {
      meter.stop();
      meterRef.current = null;
      setSteps(0);
    };
  }, [audioStream, micOn]);

  useEffect(() => {
    const element = audioRef.current;
    if (!testing || !micOn || !audioStream || !element) return;
    let current = true;
    const fail = (failure: LoopbackError) => {
      if (!current) return;
      setError(failure);
      setTesting(false);
    };
    // A separate capture without echo cancellation (ADR 0006): the
    // call's track stays as it is.
    const loopback = createMicLoopback(audioStream, element, {
      env: envRef.current,
      onInterrupted: fail,
    });
    void loopback.start().then((result) => {
      if (!result.ok && result.error.kind !== 'aborted') fail(result.error);
    });
    return () => {
      current = false;
      loopback.stop();
    };
  }, [testing, micOn, audioStream]);

  const available = (id: string | null) =>
    id !== null && outputs?.some((d) => d.deviceId === id) ? id : null;
  const remembered = outputs
    ? resolveDeviceChoice(preference, {
        videoInputs: [],
        audioInputs: [],
        audioOutputs: outputs,
      }).audioOutputId
    : null;
  // A chosen output that was unplugged falls back like a remembered one.
  const outputId = outputSupported
    ? (available(chosenOutput) ?? remembered)
    : null;

  // The <audio> element is only rendered while there is a stream, so the
  // output is applied again when it mounts.
  const hasStream = audioStream !== null;
  useEffect(() => {
    const element = audioRef.current;
    if (!outputSupported || !hasStream || !element) return;
    setOutputDevice(element, outputId ?? '').catch((cause: unknown) => {
      setError({
        kind: 'unknown',
        name: cause instanceof Error ? cause.name : 'Error',
        message: cause instanceof Error ? cause.message : String(cause),
      });
    });
  }, [outputSupported, outputId, hasStream]);

  return {
    steps,
    visualRef,
    suspended,
    activateMeter: () => void meterRef.current?.resume(),
    testing,
    toggleTest: () => {
      setError(null);
      setTesting((on) => !on);
    },
    error,
    audioRef,
    outputSupported,
    outputId,
    selectOutput: (deviceId) => {
      setChosenOutput(deviceId);
      const label = outputs?.find((d) => d.deviceId === deviceId)?.label;
      saveDevicePreference(
        {
          ...loadDevicePreference(storage),
          audioOutputId: deviceId,
          audioOutputLabel: label,
        },
        storage,
      );
    },
  };
}
