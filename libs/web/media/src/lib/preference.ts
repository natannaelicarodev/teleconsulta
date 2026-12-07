import type { DeviceLists, MediaDeviceSummary } from './devices.js';

/**
 * The devices the user picked last time. Both id and label are kept:
 * Firefox and Safari can give the same device a new id (private windows,
 * cleared site data), and then the label still finds it.
 */
export interface DevicePreference {
  videoInputId?: string;
  videoInputLabel?: string;
  audioInputId?: string;
  audioInputLabel?: string;
  audioOutputId?: string;
  audioOutputLabel?: string;
}

/** A remembered device for one kind; null means the browser default. */
export interface DeviceChoice {
  videoInputId: string | null;
  audioInputId: string | null;
  audioOutputId: string | null;
}

export const DEVICE_PREFERENCE_KEY = 'teleconsulta:device-preference';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const FIELDS = [
  'videoInputId',
  'videoInputLabel',
  'audioInputId',
  'audioInputLabel',
  'audioOutputId',
  'audioOutputLabel',
] as const;

function defaultStorage(): StorageLike | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    // Reading localStorage itself throws when storage is blocked
    // (some privacy settings). No preference is the right fallback.
    return undefined;
  }
}

/** Keeps only string fields; anything else in storage is ignored. */
function sanitize(value: unknown): DevicePreference {
  if (typeof value !== 'object' || value === null) return {};
  const preference: DevicePreference = {};
  for (const field of FIELDS) {
    const item: unknown = (value as Record<string, unknown>)[field];
    if (typeof item === 'string' && item !== '') preference[field] = item;
  }
  return preference;
}

/**
 * Reads the saved preference. Never throws: blocked storage or invalid
 * JSON mean "no preference".
 */
export function loadDevicePreference(
  storage: StorageLike | undefined = defaultStorage(),
): DevicePreference {
  if (!storage) return {};
  try {
    const raw = storage.getItem(DEVICE_PREFERENCE_KEY);
    return raw === null ? {} : sanitize(JSON.parse(raw));
  } catch {
    // Blocked storage or corrupted JSON: start without a preference.
    return {};
  }
}

/**
 * Saves the preference. Returns false when storage is unavailable or full
 * (the choice still applies for this visit, it just is not remembered).
 */
export function saveDevicePreference(
  preference: DevicePreference,
  storage: StorageLike | undefined = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(
      DEVICE_PREFERENCE_KEY,
      JSON.stringify(sanitize(preference)),
    );
    return true;
  } catch {
    // Quota exceeded or storage blocked: not remembering is acceptable.
    return false;
  }
}

function find(
  devices: MediaDeviceSummary[],
  id: string | undefined,
  label: string | undefined,
): string | null {
  const byId = id ? devices.find((d) => d.deviceId === id) : undefined;
  if (byId) return byId.deviceId;
  const byLabel = label ? devices.find((d) => d.label === label) : undefined;
  return byLabel?.deviceId ?? null;
}

/**
 * Finds the remembered devices among the available ones: by id, then by
 * label, else null (browser default).
 */
export function resolveDeviceChoice(
  preference: DevicePreference,
  available: Pick<DeviceLists, 'videoInputs' | 'audioInputs'> &
    Partial<Pick<DeviceLists, 'audioOutputs'>>,
): DeviceChoice {
  return {
    videoInputId: find(
      available.videoInputs,
      preference.videoInputId,
      preference.videoInputLabel,
    ),
    audioInputId: find(
      available.audioInputs,
      preference.audioInputId,
      preference.audioInputLabel,
    ),
    audioOutputId: find(
      available.audioOutputs ?? [],
      preference.audioOutputId,
      preference.audioOutputLabel,
    ),
  };
}
