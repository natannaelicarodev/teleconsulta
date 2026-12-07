import { FakeTrack, fakeStream, mediaError } from '../testing.js';
import type { MediaEnvironment } from './support.js';
import {
  buildConstraints,
  onTrackEnded,
  requestMediaStream,
  stopStream,
  targetOf,
} from './stream.js';

function envWith(getUserMedia: MediaDevices['getUserMedia']): MediaEnvironment {
  return { isSecureContext: true, mediaDevices: { getUserMedia } };
}

describe('buildConstraints', () => {
  it('asks for any device when no deviceId is given', () => {
    expect(buildConstraints({ video: {}, audio: false })).toEqual({
      video: true,
      audio: false,
    });
  });

  it('uses ideal for a remembered device and exact for a strict one', () => {
    expect(
      buildConstraints({
        video: { deviceId: 'cam-1' },
        audio: { deviceId: 'mic-1', strict: true },
      }),
    ).toEqual({
      video: { deviceId: { ideal: 'cam-1' } },
      audio: { deviceId: { exact: 'mic-1' } },
    });
  });
});

describe('targetOf', () => {
  it('names the requested devices', () => {
    expect(targetOf({ video: {}, audio: false })).toBe('camera');
    expect(targetOf({ video: false, audio: {} })).toBe('microphone');
    expect(targetOf({ video: {}, audio: {} })).toBe('camera-and-microphone');
  });
});

describe('requestMediaStream', () => {
  it('returns the stream on success', async () => {
    const stream = fakeStream(new FakeTrack('video'));
    const getUserMedia = vi.fn().mockResolvedValue(stream);

    const result = await requestMediaStream(
      { video: {}, audio: {} },
      envWith(getUserMedia),
    );

    expect(result).toEqual({ ok: true, value: stream });
    expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: true });
  });

  it('calls getUserMedia with mediaDevices as this', async () => {
    const mediaDevices = {
      getUserMedia(this: unknown) {
        return this === mediaDevices
          ? Promise.resolve(fakeStream())
          : Promise.reject(mediaError('TypeError', 'Illegal invocation'));
      },
    } as Pick<MediaDevices, 'getUserMedia'>;

    const result = await requestMediaStream(
      { video: {}, audio: false },
      { isSecureContext: true, mediaDevices },
    );

    expect(result.ok).toBe(true);
  });

  it('returns a typed error instead of throwing', async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValue(mediaError('NotAllowedError'));

    const result = await requestMediaStream(
      { video: false, audio: {} },
      envWith(getUserMedia),
    );

    expect(result).toEqual({
      ok: false,
      error: { kind: 'permission-denied', target: 'microphone' },
    });
  });

  it('reports an insecure context without calling getUserMedia', async () => {
    const getUserMedia = vi.fn();

    const result = await requestMediaStream(
      { video: {}, audio: {} },
      { isSecureContext: false, mediaDevices: { getUserMedia } },
    );

    expect(result).toEqual({ ok: false, error: { kind: 'insecure-context' } });
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('reports a browser without getUserMedia as unsupported', async () => {
    const result = await requestMediaStream(
      { video: {}, audio: {} },
      { isSecureContext: true, mediaDevices: undefined },
    );

    expect(result).toEqual({ ok: false, error: { kind: 'unsupported' } });
  });
});

describe('stopStream', () => {
  it('stops every track', () => {
    const video = new FakeTrack('video');
    const audio = new FakeTrack('audio');

    stopStream(fakeStream(video, audio));

    expect(video.stopCalls).toBe(1);
    expect(audio.stopCalls).toBe(1);
  });

  it('accepts null', () => {
    expect(() => stopStream(null)).not.toThrow();
  });
});

describe('onTrackEnded', () => {
  it('reports the track that ended', () => {
    const video = new FakeTrack('video');
    const listener = vi.fn();
    onTrackEnded(fakeStream(video, new FakeTrack('audio')), listener);

    video.end();

    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith(video);
  });

  it('stops listening after unsubscribe', () => {
    const audio = new FakeTrack('audio');
    const listener = vi.fn();
    const unsubscribe = onTrackEnded(fakeStream(audio), listener);

    unsubscribe();
    audio.end();

    expect(listener).not.toHaveBeenCalled();
  });
});
