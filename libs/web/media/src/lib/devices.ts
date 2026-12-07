import { classifyMediaError, type MediaResult } from './errors.js';
import { defaultMediaEnvironment, type MediaEnvironment } from './support.js';

export interface MediaDeviceSummary {
  deviceId: string;
  groupId: string;
  label: string;
  kind: MediaDeviceKind;
}

export interface DeviceLists {
  videoInputs: MediaDeviceSummary[];
  audioInputs: MediaDeviceSummary[];
  audioOutputs: MediaDeviceSummary[];
  /**
   * Before permission is granted, browsers hide labels (and often ids),
   * and may list at most one device per kind. The kinds are still right.
   */
  hasLabels: boolean;
}

function summarize(info: MediaDeviceInfo): MediaDeviceSummary {
  return {
    deviceId: info.deviceId,
    groupId: info.groupId,
    label: info.label,
    kind: info.kind,
  };
}

/** Lists cameras, microphones and audio outputs. Never throws. */
export async function listDevices(
  env: MediaEnvironment = defaultMediaEnvironment(),
): Promise<MediaResult<DeviceLists>> {
  const enumerate = env.mediaDevices?.enumerateDevices;
  if (typeof enumerate !== 'function') {
    return { ok: false, error: { kind: 'unsupported' } };
  }

  try {
    const infos = (await enumerate.call(env.mediaDevices)).map(summarize);
    const ofKind = (kind: MediaDeviceKind) =>
      infos.filter((info) => info.kind === kind);
    return {
      ok: true,
      value: {
        videoInputs: ofKind('videoinput'),
        audioInputs: ofKind('audioinput'),
        audioOutputs: ofKind('audiooutput'),
        hasLabels: infos.some((info) => info.label !== ''),
      },
    };
  } catch (error: unknown) {
    return {
      ok: false,
      error: classifyMediaError(error, 'camera-and-microphone'),
    };
  }
}

/**
 * Calls `listener` when a device is plugged in or removed. Returns a
 * function that stops listening. Without support it never calls.
 */
export function onDeviceChange(
  listener: () => void,
  env: MediaEnvironment = defaultMediaEnvironment(),
): () => void {
  const mediaDevices = env.mediaDevices;
  if (!mediaDevices?.addEventListener) return () => undefined;

  mediaDevices.addEventListener('devicechange', listener);
  return () => mediaDevices.removeEventListener?.('devicechange', listener);
}
