import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import {
  createFakeMediaEnv,
  flush,
  tracksOf,
} from '@teleconsulta/media/testing';
import { useLocalMedia } from './useLocalMedia';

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
});
