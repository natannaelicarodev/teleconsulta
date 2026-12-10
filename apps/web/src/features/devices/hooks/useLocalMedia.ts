import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  createLocalMedia,
  loadDevicePreference,
  saveDevicePreference,
  type DeviceSlot,
  type LocalMedia,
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
  /**
   * While false, no device is open: the page shows a screen without the
   * pre-call (not found, denied, call ended). Defaults to true.
   */
  enabled?: boolean;
}

export interface LocalMediaControls extends LocalMediaSnapshot {
  /** The object itself, for the call machine (it sends its tracks). */
  localMedia: LocalMedia;
  toggleCamera: () => void;
  toggleMicrophone: () => void;
  retry: () => void;
  /** Switches device and remembers it (id and label) for the next visit. */
  selectDevice: (slot: DeviceSlot, deviceId: string) => void;
}

/**
 * Thin React binding over `createLocalMedia` (libs/web/media), where all
 * the media logic lives. The page owns it: one object per mount, started
 * while `enabled` and stopped (every track) when disabled or unmounted.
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

  const enabled = options.enabled ?? true;
  useEffect(() => {
    if (!enabled) {
      return;
    }
    media.start();
    return () => media.stop();
  }, [media, enabled]);

  // getSnapshot returns the same object until something changes;
  // otherwise React would re-render forever.
  const snapshot = useSyncExternalStore(media.subscribe, media.getSnapshot);

  return {
    ...snapshot,
    localMedia: media,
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
