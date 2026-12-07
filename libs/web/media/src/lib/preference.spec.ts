import {
  DEVICE_PREFERENCE_KEY,
  loadDevicePreference,
  resolveDeviceChoice,
  saveDevicePreference,
} from './preference.js';
import type { MediaDeviceSummary } from './devices.js';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  };
}

const throwing = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

function device(
  kind: MediaDeviceKind,
  deviceId: string,
  label: string,
): MediaDeviceSummary {
  return { kind, deviceId, label, groupId: '' };
}

describe('device preference storage', () => {
  it('saves and loads id and label', () => {
    const storage = memoryStorage();
    const preference = {
      videoInputId: 'cam-2',
      videoInputLabel: 'Logi C270',
      audioInputId: 'mic-1',
      audioInputLabel: 'Fifine',
    };

    expect(saveDevicePreference(preference, storage)).toBe(true);
    expect(loadDevicePreference(storage)).toEqual(preference);
  });

  it('returns no preference when nothing is saved', () => {
    expect(loadDevicePreference(memoryStorage())).toEqual({});
  });

  it('ignores invalid JSON and fields that are not strings', () => {
    expect(
      loadDevicePreference(
        memoryStorage({ [DEVICE_PREFERENCE_KEY]: '{not json' }),
      ),
    ).toEqual({});
    expect(
      loadDevicePreference(
        memoryStorage({
          [DEVICE_PREFERENCE_KEY]: JSON.stringify({
            videoInputId: 42,
            audioInputId: 'mic-1',
            other: 'x',
          }),
        }),
      ),
    ).toEqual({ audioInputId: 'mic-1' });
  });

  it('never throws when storage is blocked or full', () => {
    expect(loadDevicePreference(throwing)).toEqual({});
    expect(saveDevicePreference({ videoInputId: 'cam' }, throwing)).toBe(false);
    expect(loadDevicePreference(undefined)).toEqual({});
    expect(saveDevicePreference({}, undefined)).toBe(false);
  });
});

describe('resolveDeviceChoice', () => {
  const available = {
    videoInputs: [
      device('videoinput', 'cam-1', 'Integrated'),
      device('videoinput', 'cam-2', 'Logi C270'),
    ],
    audioInputs: [device('audioinput', 'mic-1', 'Fifine')],
  };

  it('finds the device by id', () => {
    expect(
      resolveDeviceChoice(
        { videoInputId: 'cam-2', audioInputId: 'mic-1' },
        available,
      ),
    ).toEqual({ videoInputId: 'cam-2', audioInputId: 'mic-1' });
  });

  it('finds the device by label when the id changed', () => {
    expect(
      resolveDeviceChoice(
        { videoInputId: 'old-id', videoInputLabel: 'Logi C270' },
        available,
      ),
    ).toEqual({ videoInputId: 'cam-2', audioInputId: null });
  });

  it('falls back to the default when the device is gone', () => {
    expect(
      resolveDeviceChoice(
        { videoInputId: 'gone', videoInputLabel: 'Gone cam' },
        available,
      ),
    ).toEqual({ videoInputId: null, audioInputId: null });
  });
});
