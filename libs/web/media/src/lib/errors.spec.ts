import { mediaError } from '../testing.js';
import { classifyMediaError } from './errors.js';

describe('classifyMediaError', () => {
  it.each([
    ['NotAllowedError', 'permission-denied'],
    ['PermissionDeniedError', 'permission-denied'],
    ['SecurityError', 'permission-denied'],
    ['NotFoundError', 'no-device'],
    ['DevicesNotFoundError', 'no-device'],
    ['NotReadableError', 'device-in-use'],
    ['TrackStartError', 'device-in-use'],
    ['OverconstrainedError', 'device-not-found'],
    ['ConstraintNotSatisfiedError', 'device-not-found'],
  ] as const)('maps %s to %s, keeping the target', (name, kind) => {
    expect(classifyMediaError(mediaError(name), 'camera')).toEqual({
      kind,
      target: 'camera',
    });
  });

  it('maps NotSupportedError to unsupported', () => {
    expect(
      classifyMediaError(mediaError('NotSupportedError'), 'microphone'),
    ).toEqual({ kind: 'unsupported' });
  });

  it('keeps name and message of an unexpected error', () => {
    expect(
      classifyMediaError(mediaError('AbortError', 'boom'), 'camera'),
    ).toEqual({ kind: 'unknown', name: 'AbortError', message: 'boom' });
  });

  it('handles values that are not errors', () => {
    expect(classifyMediaError('oops', 'camera')).toEqual({
      kind: 'unknown',
      name: 'UnknownError',
      message: 'oops',
    });
    expect(classifyMediaError(null, 'camera')).toEqual({
      kind: 'unknown',
      name: 'UnknownError',
      message: '',
    });
  });
});
