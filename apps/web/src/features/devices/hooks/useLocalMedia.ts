import { useEffect, useState } from 'react';
import {
  onTrackEnded,
  requestMediaStream,
  stopStream,
  type MediaEnvironment,
  type MediaError,
} from '@teleconsulta/media';

export type LocalMediaState =
  | { status: 'off' }
  | { status: 'requesting' }
  | { status: 'live'; stream: MediaStream }
  | { status: 'error'; error: MediaError };

export interface UseLocalMediaOptions {
  /** Fake getUserMedia for tests; defaults to the browser's. */
  env?: MediaEnvironment;
}

export interface LocalMedia {
  state: LocalMediaState;
  cameraOn: boolean;
  micOn: boolean;
  toggleCamera: () => void;
  toggleMicrophone: () => void;
  retry: () => void;
}

/**
 * Camera and microphone for the pre-call screen.
 *
 * Each change of camera/mic on/off starts a new request. The effect's
 * cleanup marks the previous request stale and stops its stream, so the
 * last request wins: a slow, superseded getUserMedia that resolves later
 * has its tracks stopped and is discarded. Unmounting works the same way.
 * Turning a device off stops its track (the camera light goes out).
 */
export function useLocalMedia({ env }: UseLocalMediaOptions = {}): LocalMedia {
  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LocalMediaState>({
    status: 'requesting',
  });

  useEffect(() => {
    if (!cameraOn && !micOn) {
      setState({ status: 'off' });
      return;
    }

    let stale = false;
    let stream: MediaStream | null = null;
    let unsubscribe: (() => void) | null = null;

    setState({ status: 'requesting' });
    void requestMediaStream(
      { video: cameraOn ? {} : false, audio: micOn ? {} : false },
      env,
    ).then((result) => {
      if (stale) {
        if (result.ok) stopStream(result.value);
        return;
      }
      if (!result.ok) {
        setState({ status: 'error', error: result.error });
        return;
      }
      stream = result.value;
      // A track that ends by itself (unplugged, permission revoked) gets a
      // fresh request, which then reports the real reason.
      unsubscribe = onTrackEnded(stream, () => setAttempt((n) => n + 1));
      setState({ status: 'live', stream });
    });

    return () => {
      stale = true;
      unsubscribe?.();
      stopStream(stream);
    };
  }, [cameraOn, micOn, attempt, env]);

  return {
    state,
    cameraOn,
    micOn,
    toggleCamera: () => setCameraOn((on) => !on),
    toggleMicrophone: () => setMicOn((on) => !on),
    retry: () => setAttempt((n) => n + 1),
  };
}
