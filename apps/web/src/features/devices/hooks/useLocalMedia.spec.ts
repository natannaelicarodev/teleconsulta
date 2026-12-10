import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import {
  createFakeMediaEnv,
  flush,
  tracksOf,
} from '@teleconsulta/media/testing';
import { DEVICE_PREFERENCE_KEY } from '@teleconsulta/media';
import { useLocalMedia } from './useLocalMedia';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  };
}

async function settle() {
  await act(async () => {
    await flush();
  });
}

describe('useLocalMedia', () => {
  it('starts on mount and exposes the live stream', async () => {
    const fake = createFakeMediaEnv();
    const { result } = renderHook(() => useLocalMedia({ env: fake.env }));
    await settle();

    expect(result.current.requesting).toBe(true);
    await act(async () => {
      fake.calls[0]?.grant();
      await flush();
    });

    expect(result.current.stream?.getTracks()).toHaveLength(2);
    expect(result.current.videoStream).not.toBeNull();
  });

  it('stops every track on unmount', async () => {
    const fake = createFakeMediaEnv();
    const { unmount } = renderHook(() => useLocalMedia({ env: fake.env }));
    await settle();
    const stream = fake.calls[0]?.grant();
    await settle();

    unmount();

    expect(stream && tracksOf(stream).map((t) => t.stopCalls)).toEqual([1, 1]);
  });

  it('while disabled, opens no device', async () => {
    const fake = createFakeMediaEnv();
    renderHook(() => useLocalMedia({ env: fake.env, enabled: false }));
    await settle();
    expect(fake.calls).toHaveLength(0);
  });

  it('stops every track when disabled (the call ended), keeping the same object', async () => {
    const fake = createFakeMediaEnv();
    const { result, rerender } = renderHook(
      ({ enabled }) => useLocalMedia({ env: fake.env, enabled }),
      { initialProps: { enabled: true } },
    );
    await settle();
    const stream = fake.calls[0]?.grant();
    await settle();
    const object = result.current.localMedia;

    rerender({ enabled: false });
    await settle();

    expect(stream && tracksOf(stream).map((t) => t.stopCalls)).toEqual([1, 1]);
    expect(result.current.localMedia).toBe(object);
    expect(result.current.localMedia.getSnapshot().running).toBe(false);
  });

  it('works under StrictMode (start, stop, start)', async () => {
    const fake = createFakeMediaEnv();
    const { result } = renderHook(() => useLocalMedia({ env: fake.env }), {
      wrapper: StrictMode,
    });
    await settle();
    await act(async () => {
      fake.pending().forEach((call) => call.grant());
      await flush();
    });

    expect(fake.maxInFlight).toBe(1);
    expect(result.current.stream?.getTracks()).toHaveLength(2);
  });

  it('does not re-render while nothing changes', async () => {
    const fake = createFakeMediaEnv();
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useLocalMedia({ env: fake.env });
    });
    await settle();
    fake.calls[0]?.grant();
    await settle();
    const settled = renders;

    await settle();
    await settle();

    expect(renders).toBe(settled);
    expect(renders).toBeLessThan(10);
  });

  it('toggles flip the wished state', async () => {
    const fake = createFakeMediaEnv();
    const { result } = renderHook(() => useLocalMedia({ env: fake.env }));
    await settle();

    act(() => result.current.toggleCamera());
    expect(result.current.cameraOn).toBe(false);

    act(() => result.current.toggleMicrophone());
    expect(result.current.micOn).toBe(false);
  });

  it('remembers an explicit choice with its label', async () => {
    const fake = createFakeMediaEnv({ cameras: 2 });
    const storage = memoryStorage();
    const { result } = renderHook(() =>
      useLocalMedia({ env: fake.env, storage }),
    );
    await settle();
    fake.calls[0]?.grant();
    await settle();

    act(() => result.current.selectDevice('camera', 'videoinput-1'));

    expect(JSON.parse(storage.data.get(DEVICE_PREFERENCE_KEY) ?? '{}')).toEqual(
      {
        videoInputId: 'videoinput-1',
        videoInputLabel: 'videoinput 1',
      },
    );
  });

  it('asks for the remembered device on the next visit', async () => {
    const fake = createFakeMediaEnv({ cameras: 2 });
    const storage = memoryStorage({
      [DEVICE_PREFERENCE_KEY]: JSON.stringify({ videoInputId: 'videoinput-1' }),
    });
    renderHook(() => useLocalMedia({ env: fake.env, storage }));
    await settle();

    expect(fake.calls[0]?.constraints.video).toEqual({
      deviceId: { ideal: 'videoinput-1' },
    });
  });
});
