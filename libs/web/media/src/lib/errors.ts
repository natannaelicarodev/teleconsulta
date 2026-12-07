/** Which devices a request asked for; error messages name them. */
export type MediaTarget = 'camera' | 'microphone' | 'camera-and-microphone';

export type MediaError =
  | { kind: 'permission-denied'; target: MediaTarget }
  | { kind: 'no-device'; target: MediaTarget }
  | { kind: 'device-in-use'; target: MediaTarget }
  | { kind: 'device-not-found'; target: MediaTarget }
  | { kind: 'insecure-context' }
  | { kind: 'unsupported' }
  | { kind: 'unknown'; name: string; message: string };

export type MediaErrorKind = MediaError['kind'];

/** Expected failures are values, not exceptions (decision 1). */
export type MediaResult<T> =
  { ok: true; value: T } | { ok: false; error: MediaError };

/**
 * Error names from getUserMedia, per browser. The legacy names
 * (PermissionDeniedError, DevicesNotFoundError, TrackStartError,
 * ConstraintNotSatisfiedError) come from older Chrome versions.
 */
const KIND_BY_NAME: Readonly<
  Record<
    string,
    | 'permission-denied'
    | 'no-device'
    | 'device-in-use'
    | 'device-not-found'
    | 'unsupported'
  >
> = {
  NotAllowedError: 'permission-denied',
  PermissionDeniedError: 'permission-denied',
  SecurityError: 'permission-denied',
  NotFoundError: 'no-device',
  DevicesNotFoundError: 'no-device',
  NotReadableError: 'device-in-use',
  TrackStartError: 'device-in-use',
  OverconstrainedError: 'device-not-found',
  ConstraintNotSatisfiedError: 'device-not-found',
  NotSupportedError: 'unsupported',
};

function readName(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return typeof error.name === 'string' ? error.name : undefined;
  }
  return undefined;
}

function readMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return typeof error.message === 'string' ? error.message : '';
  }
  return typeof error === 'string' ? error : '';
}

/** Turns whatever getUserMedia rejected with into a typed MediaError. */
export function classifyMediaError(
  error: unknown,
  target: MediaTarget,
): MediaError {
  const name = readName(error);
  const kind = name === undefined ? undefined : KIND_BY_NAME[name];

  switch (kind) {
    case 'unsupported':
      return { kind };
    case undefined:
      return {
        kind: 'unknown',
        name: name ?? 'UnknownError',
        message: readMessage(error),
      };
    default:
      return { kind, target };
  }
}
