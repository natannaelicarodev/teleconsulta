import { act, renderHook, waitFor } from '@testing-library/react';
import type { MediaEnvironment } from '@teleconsulta/media';
import {
  deferred,
  FakeTrack,
  fakeStream,
  mediaError,
  tracksOf,
  type Deferred,
} from '@teleconsulta/media/testing';
import { useLocalMedia } from './useLocalMedia';

/** getUserMedia whose calls the test resolves one by one, in any order. */
function controlledEnv() {
  const calls: {
    constraints: MediaStreamConstraints;
    pending: Deferred<MediaStream>;
  }[] = [];
  const getUserMedia = vi.fn((constraints: MediaStreamConstraints) => {
    const pending = deferred<MediaStream>();
    calls.push({ constraints, pending });
    return pending.promise;
  });
  const env: MediaEnvironment = {
    isSecureContext: true,
    mediaDevices: { getUserMedia },
  };
  return { env, calls };
}

function cameraAndMic(): MediaStream {
  return fakeStream(new FakeTrack('video'), new FakeTrack('audio'));
}

describe('useLocalMedia', () => {
  it('asks for camera and microphone and goes live', async () => {
    const { env, calls } = controlledEnv();
    const { result } = renderHook(() => useLocalMedia({ env }));

    expect(result.current.state).toEqual({ status: 'requesting' });
    expect(calls[0]?.constraints).toEqual({ video: true, audio: true });

    const stream = cameraAndMic();
    await act(async () => calls[0]?.pending.resolve(stream));

    expect(result.current.state).toEqual({ status: 'live', stream });
  });

  it('reports a typed error', async () => {
    const { env, calls } = controlledEnv();
    const { result } = renderHook(() => useLocalMedia({ env }));

    await act(async () =>
      calls[0]?.pending.reject(mediaError('NotAllowedError')),
    );

    expect(result.current.state).toEqual({
      status: 'error',
      error: { kind: 'permission-denied', target: 'camera-and-microphone' },
    });
  });

  it('last request wins: a superseded request that resolves later is stopped', async () => {
    const { env, calls } = controlledEnv();
    const { result } = renderHook(() => useLocalMedia({ env }));

    // Second request (camera off) while the first is still pending.
    act(() => result.current.toggleCamera());
    expect(calls).toHaveLength(2);
    expect(calls[1]?.constraints).toEqual({ video: false, audio: true });

    const second = fakeStream(new FakeTrack('audio'));
    await act(async () => calls[1]?.pending.resolve(second));
    const first = cameraAndMic();
    await act(async () => calls[0]?.pending.resolve(first));

    tracksOf(first).forEach((track) => expect(track.stopCalls).toBe(1));
    tracksOf(second).forEach((track) => expect(track.stopCalls).toBe(0));
    expect(result.current.state).toEqual({ status: 'live', stream: second });
  });

  it('stops a stream that resolves after unmount', async () => {
    const { env, calls } = controlledEnv();
    const { unmount } = renderHook(() => useLocalMedia({ env }));

    unmount();
    const late = cameraAndMic();
    await act(async () => calls[0]?.pending.resolve(late));

    tracksOf(late).forEach((track) => expect(track.stopCalls).toBe(1));
  });

  it('stops the live stream on unmount', async () => {
    const { env, calls } = controlledEnv();
    const { unmount } = renderHook(() => useLocalMedia({ env }));
    const stream = cameraAndMic();
    await act(async () => calls[0]?.pending.resolve(stream));

    unmount();

    tracksOf(stream).forEach((track) => expect(track.stopCalls).toBe(1));
  });

  it('turning the camera off stops the old tracks before asking again', async () => {
    const { env, calls } = controlledEnv();
    const { result } = renderHook(() => useLocalMedia({ env }));
    const stream = cameraAndMic();
    await act(async () => calls[0]?.pending.resolve(stream));

    act(() => result.current.toggleCamera());

    expect(result.current.cameraOn).toBe(false);
    tracksOf(stream).forEach((track) => expect(track.stopCalls).toBe(1));
    expect(calls[1]?.constraints).toEqual({ video: false, audio: true });
  });

  it('is off without a request when camera and microphone are off', async () => {
    const { env, calls } = controlledEnv();
    const { result } = renderHook(() => useLocalMedia({ env }));
    await act(async () => calls[0]?.pending.resolve(cameraAndMic()));

    act(() => result.current.toggleCamera());
    act(() => result.current.toggleMicrophone());

    expect(result.current.state).toEqual({ status: 'off' });
    expect(calls).toHaveLength(2);
  });

  it('asks again when a track ends by itself', async () => {
    const { env, calls } = controlledEnv();
    renderHook(() => useLocalMedia({ env }));
    const video = new FakeTrack('video');
    await act(async () =>
      calls[0]?.pending.resolve(fakeStream(video, new FakeTrack('audio'))),
    );

    act(() => video.end());

    await waitFor(() => expect(calls).toHaveLength(2));
  });

  it('retry asks again after an error', async () => {
    const { env, calls } = controlledEnv();
    const { result } = renderHook(() => useLocalMedia({ env }));
    await act(async () =>
      calls[0]?.pending.reject(mediaError('NotReadableError')),
    );

    act(() => result.current.retry());
    const stream = cameraAndMic();
    await act(async () => calls[1]?.pending.resolve(stream));

    expect(result.current.state).toEqual({ status: 'live', stream });
  });
});
