import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  createLocalMedia,
  loadDevicePreference,
  saveDevicePreference,
  type DeviceSlot,
  type LocalMediaSnapshot,
  type MediaEnvironment,
} from '@teleconsulta/media';
import { useMediaEnvironment } from '@/features/devices/MediaEnvironmentProvider';

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface UseLocalMediaOptions {
  /** Fake media environment for tests. Read once, on mount. */
  env?: MediaEnvironment;
  /** Where the device preference lives. Defaults to localStorage. */
  storage?: PreferenceStorage;
}

export interface LocalMediaControls extends LocalMediaSnapshot {
  toggleCamera: () => void;
  toggleMicrophone: () => void;
  retry: () => void;
  /** Switches device and remembers it (id and label) for the next visit. */
  selectDevice: (slot: DeviceSlot, deviceId: string) => void;
}

/**
 * Thin React binding over `createLocalMedia` (libs/web/media), where all
 * the media logic lives. Starts on mount and stops every track on unmount.
 * StrictMode's mount, unmount, mount runs start, stop, start on the same
 * object, which createLocalMedia supports.
 */
export function useLocalMedia(
  options: UseLocalMediaOptions = {},
): LocalMediaControls {
  const provided = useMediaEnvironment();
  const env = options.env ?? provided.media;
  const storage = options.storage ?? provided.storage;
  const [media] = useState(() =>
    createLocalMedia(env, { preference: loadDevicePreference(storage) }),
  );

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
    selectDevice: (slot, deviceId) => {
      media.selectDevice(slot, deviceId);
      // Only explicit choices are remembered, with the label as a backup
      // for browsers that change device ids.
      const devices = media.getSnapshot().devices;
      const list =
        slot === 'camera' ? devices?.videoInputs : devices?.audioInputs;
      const label = list?.find((d) => d.deviceId === deviceId)?.label;
      const previous = loadDevicePreference(storage);
      saveDevicePreference(
        slot === 'camera'
          ? { ...previous, videoInputId: deviceId, videoInputLabel: label }
          : { ...previous, audioInputId: deviceId, audioInputLabel: label },
        storage,
      );
    },
  };
}
