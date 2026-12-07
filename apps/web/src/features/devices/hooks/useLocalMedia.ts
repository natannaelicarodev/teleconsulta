import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  createLocalMedia,
  type LocalMediaSnapshot,
  type MediaEnvironment,
} from '@teleconsulta/media';

export interface UseLocalMediaOptions {
  /** Fake media environment for tests. Read once, on mount. */
  env?: MediaEnvironment;
}

export interface LocalMediaControls extends LocalMediaSnapshot {
  toggleCamera: () => void;
  toggleMicrophone: () => void;
  retry: () => void;
}

/**
 * Thin React binding over `createLocalMedia` (libs/web/media), where all
 * the media logic lives. Starts on mount and stops every track on unmount.
 * StrictMode's mount, unmount, mount runs start, stop, start on the same
 * object, which createLocalMedia supports.
 */
export function useLocalMedia({
  env,
}: UseLocalMediaOptions = {}): LocalMediaControls {
  const [media] = useState(() => createLocalMedia(env));

  useEffect(() => {
    media.start();
    return () => media.stop();
  }, [media]);

  // getSnapshot returns the same object until something changes;
  // otherwise React would re-render forever.
  const snapshot = useSyncExternalStore(media.subscribe, media.getSnapshot);

  return {
    ...snapshot,
    toggleCamera: () => media.setCameraOn(!media.getSnapshot().cameraOn),
    toggleMicrophone: () => media.setMicOn(!media.getSnapshot().micOn),
    retry: () => media.retry(),
  };
}
