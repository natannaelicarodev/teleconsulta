import {
  createFakeMediaEnv,
  FakeTrack,
  fakeStream,
  flush,
  tracksOf,
} from '../testing.js';
import { switchMediaStream } from './switch.js';

describe('switchMediaStream', () => {
  it('turning a kind off stops only its tracks', async () => {
    const fake = createFakeMediaEnv();
    const video = new FakeTrack('video');
    const audio = new FakeTrack('audio');

    const result = await switchMediaStream(
      fakeStream(video, audio),
      { kind: 'video', track: false },
      fake.env,
    );

    expect(video.stopCalls).toBe(1);
    expect(audio.stopCalls).toBe(0);
    expect(result.error).toBeNull();
    expect(result.stream && tracksOf(result.stream)).toEqual([audio]);
    expect(fake.calls).toHaveLength(0);
  });

  it('stops the old track BEFORE asking for the new one (iOS)', async () => {
    const fake = createFakeMediaEnv();
    const oldVideo = new FakeTrack('video');
    const audio = new FakeTrack('audio');

    const pending = switchMediaStream(
      fakeStream(oldVideo, audio),
      { kind: 'video', track: { deviceId: 'cam-2', strict: true } },
      fake.env,
    );
    await flush();

    expect(oldVideo.stopCalls).toBe(1);
    expect(fake.calls[0]?.constraints).toEqual({
      video: { deviceId: { exact: 'cam-2' } },
      audio: false,
    });

    const granted = fake.calls[0]?.grant();
    const result = await pending;
    const newVideo = granted && tracksOf(granted)[0];
    expect(result.stream && tracksOf(result.stream)).toEqual([audio, newVideo]);
    expect(audio.stopCalls).toBe(0);
  });

  it('keeps the other kind when the request fails', async () => {
    const fake = createFakeMediaEnv();
    const audio = new FakeTrack('audio');

    const pending = switchMediaStream(
      fakeStream(new FakeTrack('video'), audio),
      { kind: 'video', track: {} },
      fake.env,
    );
    await flush();
    fake.calls[0]?.deny('NotReadableError');
    const result = await pending;

    expect(result.error).toEqual({ kind: 'device-in-use', target: 'camera' });
    expect(result.stream && tracksOf(result.stream)).toEqual([audio]);
  });

  it('returns no stream when nothing is left', async () => {
    const fake = createFakeMediaEnv();

    const result = await switchMediaStream(
      fakeStream(new FakeTrack('audio')),
      { kind: 'audio', track: false },
      fake.env,
    );

    expect(result).toEqual({ stream: null, error: null });
  });
});
