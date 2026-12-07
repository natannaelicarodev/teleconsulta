import { createFakeMediaEnv } from '../testing.js';
import { listDevices, onDeviceChange } from './devices.js';

describe('listDevices', () => {
  it('groups devices by kind', async () => {
    const fake = createFakeMediaEnv({ cameras: 2, microphones: 1 });

    const result = await listDevices(fake.env);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.videoInputs.map((d) => d.deviceId)).toEqual([
      'videoinput-0',
      'videoinput-1',
    ]);
    expect(result.value.audioInputs).toHaveLength(1);
    expect(result.value.audioOutputs).toEqual([]);
    expect(result.value.hasLabels).toBe(true);
  });

  it('returns a typed error when listing fails', async () => {
    const fake = createFakeMediaEnv({ enumerateFails: true });

    expect(await listDevices(fake.env)).toEqual({
      ok: false,
      error: { kind: 'unsupported' },
    });
  });

  it('reports a browser without enumerateDevices as unsupported', async () => {
    expect(
      await listDevices({ isSecureContext: true, mediaDevices: {} }),
    ).toEqual({ ok: false, error: { kind: 'unsupported' } });
  });
});

describe('onDeviceChange', () => {
  it('listens until unsubscribed', () => {
    const fake = createFakeMediaEnv();
    const listener = vi.fn();

    const unsubscribe = onDeviceChange(listener, fake.env);
    fake.setDevices({ cameras: 0 });
    unsubscribe();
    fake.setDevices({ cameras: 1 });

    expect(listener).toHaveBeenCalledOnce();
  });

  it('does nothing without support', () => {
    const unsubscribe = onDeviceChange(vi.fn(), { mediaDevices: {} });
    expect(() => unsubscribe()).not.toThrow();
  });
});
