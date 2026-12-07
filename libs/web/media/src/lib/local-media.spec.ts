import {
  createFakeMediaEnv,
  flush,
  tracksOf,
  type FakeMediaEnvOptions,
} from '../testing.js';
import { createLocalMedia } from './local-media.js';

function setup(options: FakeMediaEnvOptions = {}) {
  const fake = createFakeMediaEnv(options);
  const media = createLocalMedia(fake.env);
  return { fake, media };
}

/** Starts and grants the first (combined) request. */
async function startLive(options: FakeMediaEnvOptions = {}) {
  const { fake, media } = setup(options);
  media.start();
  await flush();
  const first = fake.calls[0]?.grant();
  await flush();
  if (!first) throw new Error('no getUserMedia call');
  return { fake, media, first };
}

const liveKinds = (stream: MediaStream | null) =>
  stream
    ?.getTracks()
    .filter((t) => t.readyState === 'live')
    .map((t) => t.kind)
    .sort() ?? [];

describe('createLocalMedia', () => {
  describe('asks only for what exists', () => {
    it('lists devices, then asks for both in a single request', async () => {
      const { fake, media } = setup();
      media.start();
      await flush();

      expect(fake.calls).toHaveLength(1);
      expect(fake.calls[0]?.constraints).toEqual({ video: true, audio: true });
      expect(media.getSnapshot().requesting).toBe(true);

      fake.calls[0]?.grant();
      await flush();

      const snapshot = media.getSnapshot();
      expect(liveKinds(snapshot.stream)).toEqual(['audio', 'video']);
      expect(snapshot.requesting).toBe(false);
      expect(snapshot.errors).toEqual({ camera: null, microphone: null });
    });

    it('without a camera asks only for the microphone, with no error', async () => {
      const { fake, media } = setup({ cameras: 0 });
      media.start();
      await flush();

      expect(fake.calls[0]?.constraints).toEqual({ video: false, audio: true });
      fake.calls[0]?.grant();
      await flush();

      const snapshot = media.getSnapshot();
      expect(snapshot.missing).toEqual({ camera: true, microphone: false });
      expect(snapshot.errors).toEqual({ camera: null, microphone: null });
      expect(liveKinds(snapshot.stream)).toEqual(['audio']);
    });

    it('without a microphone asks only for the camera', async () => {
      const { fake, media } = setup({ microphones: 0 });
      media.start();
      await flush();

      expect(fake.calls[0]?.constraints).toEqual({ video: true, audio: false });
      expect(media.getSnapshot().missing).toEqual({
        camera: false,
        microphone: true,
      });
    });

    it('asks for nothing when there are no devices', async () => {
      const { fake, media } = setup({ cameras: 0, microphones: 0 });
      media.start();
      await flush();

      expect(fake.calls).toHaveLength(0);
      expect(media.getSnapshot().missing).toEqual({
        camera: true,
        microphone: true,
      });
    });

    it('asks for both when devices cannot be listed', async () => {
      const { fake, media } = setup({ enumerateFails: true });
      media.start();
      await flush();

      expect(fake.calls[0]?.constraints).toEqual({ video: true, audio: true });
      expect(media.getSnapshot().devices).toBeNull();
    });

    it('asks for a camera that is plugged in later', async () => {
      const { fake, media } = setup({ cameras: 0 });
      media.start();
      await flush();
      fake.calls[0]?.grant();
      await flush();

      fake.setDevices({ cameras: 1 });
      await flush();

      expect(fake.calls[1]?.constraints).toEqual({ video: true, audio: false });
      fake.calls[1]?.grant();
      await flush();
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio', 'video']);
    });
  });

  describe('toggles switch one kind only', () => {
    it('turning the camera off keeps the microphone track', async () => {
      const { fake, media, first } = await startLive();
      const [video, audio] = tracksOf(first);

      media.setCameraOn(false);
      await flush();

      expect(video?.stopCalls).toBe(1);
      expect(audio?.stopCalls).toBe(0);
      expect(fake.calls).toHaveLength(1);
      expect(media.getSnapshot().cameraOn).toBe(false);
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio']);
    });

    it('turning the camera back on asks for video only', async () => {
      const { fake, media, first } = await startLive();
      const audio = tracksOf(first)[1];

      media.setCameraOn(false);
      await flush();
      media.setCameraOn(true);
      await flush();

      expect(fake.calls[1]?.constraints).toEqual({ video: true, audio: false });
      fake.calls[1]?.grant();
      await flush();
      expect(audio?.stopCalls).toBe(0);
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio', 'video']);
    });
  });

  describe('reconciliation loop', () => {
    it('rapid clicks end in the state of the last click', async () => {
      const { fake, media } = await startLive();

      media.setCameraOn(false);
      media.setCameraOn(true);
      media.setCameraOn(false);
      media.setCameraOn(true);
      media.setCameraOn(false);
      await flush();

      // Each step reads the latest wish, so the loop never asked for the
      // camera in between.
      expect(fake.calls).toHaveLength(1);
      expect(media.getSnapshot().cameraOn).toBe(false);
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio']);
    });

    it('rapid clicks while a request is pending end on the last click', async () => {
      const { fake, media } = await startLive();

      media.setCameraOn(false);
      await flush();
      media.setCameraOn(true); // starts a video request
      await flush();
      media.setCameraOn(false);
      media.setCameraOn(true);
      media.setCameraOn(false);
      media.setCameraOn(true);

      const lateVideo = fake.pending()[0]?.grant();
      await flush();

      expect(media.getSnapshot().cameraOn).toBe(true);
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio', 'video']);
      // The granted track is the one in use: no extra request was needed.
      expect(fake.pending()).toHaveLength(0);
      expect(lateVideo && tracksOf(lateVideo)[0]?.stopCalls).toBe(0);
    });

    it('a request that resolves after the user turned the device off is stopped', async () => {
      const { fake, media } = await startLive();
      media.setCameraOn(false);
      await flush();
      media.setCameraOn(true);
      await flush();

      media.setCameraOn(false);
      const late = fake.pending()[0]?.grant();
      await flush();

      expect(late && tracksOf(late)[0]?.stopCalls).toBe(1);
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio']);
    });

    it('never has more than one getUserMedia in flight', async () => {
      const { fake, media } = await startLive();

      for (let i = 0; i < 4; i += 1) {
        media.setCameraOn(false);
        media.setMicOn(false);
        media.setCameraOn(true);
        media.setMicOn(true);
        await flush();
        fake.pending().forEach((call) => call.grant());
        await flush();
        fake.pending().forEach((call) => call.grant());
        await flush();
      }

      expect(fake.calls.length).toBeGreaterThan(2);
      expect(fake.maxInFlight).toBe(1);
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio', 'video']);
    });

    it('stop() with a pending request stops the stream that arrives later', async () => {
      const { fake, media } = setup();
      media.start();
      await flush();

      media.stop();
      const late = fake.calls[0]?.grant();
      await flush();

      expect(late && tracksOf(late).map((t) => t.stopCalls)).toEqual([1, 1]);
      expect(media.getSnapshot().stream).toBeNull();
      expect(media.getSnapshot().running).toBe(false);
    });

    it('stop() stops live tracks and stops listening to devicechange', async () => {
      const { fake, media, first } = await startLive();

      media.stop();

      expect(tracksOf(first).map((t) => t.stopCalls)).toEqual([1, 1]);
      expect(fake.deviceListenerCount()).toBe(0);
    });

    it('works again after stop() and start() (React StrictMode)', async () => {
      const { fake, media } = setup();
      media.start();
      media.stop();
      media.start();
      await flush();
      fake.pending().forEach((call) => call.grant());
      await flush();
      fake.pending().forEach((call) => call.grant());
      await flush();

      expect(fake.maxInFlight).toBe(1);
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio', 'video']);
      expect(fake.deviceListenerCount()).toBe(1);
    });
  });

  describe('ended tracks', () => {
    it('makes one automatic request; if it fails, waits for the user', async () => {
      const { fake, media, first } = await startLive();
      const video = tracksOf(first)[0];

      video?.end();
      await flush();
      expect(fake.calls).toHaveLength(2);
      expect(fake.calls[1]?.constraints).toEqual({ video: true, audio: false });

      fake.calls[1]?.deny('NotFoundError');
      await flush();
      await flush();

      expect(fake.calls).toHaveLength(2);
      expect(media.getSnapshot().errors.camera).toEqual({
        kind: 'no-device',
        target: 'camera',
      });
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio']);

      media.retry();
      await flush();
      expect(fake.calls).toHaveLength(3);
    });

    it('allows one automatic request per ended event', async () => {
      const { fake, media, first } = await startLive();

      tracksOf(first)[0]?.end();
      await flush();
      const second = fake.calls[1]?.grant();
      await flush();
      expect(media.getSnapshot().errors.camera).toBeNull();

      if (second) tracksOf(second)[0]?.end();
      await flush();

      expect(fake.calls).toHaveLength(3);
      expect(fake.maxInFlight).toBe(1);
    });
  });

  describe('errors', () => {
    it('a denied combined request blocks both until retry', async () => {
      const { fake, media } = setup();
      media.start();
      await flush();

      fake.calls[0]?.deny('NotAllowedError');
      await flush();
      await flush();

      const error = {
        kind: 'permission-denied',
        target: 'camera-and-microphone',
      };
      expect(media.getSnapshot().errors).toEqual({
        camera: error,
        microphone: error,
      });
      expect(fake.calls).toHaveLength(1);

      media.retry();
      await flush();
      expect(fake.calls).toHaveLength(2);
    });

    it('toggling a blocked device is a user action that tries again', async () => {
      const { fake, media } = setup();
      media.start();
      await flush();
      fake.calls[0]?.deny('NotAllowedError');
      await flush();

      media.setCameraOn(false);
      await flush();

      expect(media.getSnapshot().errors.camera).toBeNull();
      expect(fake.calls[1]?.constraints).toEqual({ video: false, audio: true });
    });

    it('reports an insecure context without calling getUserMedia', async () => {
      const { fake, media } = setup({ isSecureContext: false });
      media.start();
      await flush();

      expect(fake.calls).toHaveLength(0);
      expect(media.getSnapshot().errors.camera).toEqual({
        kind: 'insecure-context',
      });
    });
  });

  describe('snapshot (useSyncExternalStore contract)', () => {
    it('returns the same object while nothing changes', async () => {
      const { media } = await startLive();

      const a = media.getSnapshot();
      const b = media.getSnapshot();

      expect(a).toBe(b);
      expect(Object.isFrozen(a)).toBe(true);
      expect(Object.isFrozen(a.errors)).toBe(true);
    });

    it('does not notify or change for a no-op action', async () => {
      const { media } = await startLive();
      const listener = vi.fn();
      media.subscribe(listener);
      const before = media.getSnapshot();

      media.setCameraOn(true);
      media.start();
      await flush();

      expect(listener).not.toHaveBeenCalled();
      expect(media.getSnapshot()).toBe(before);
    });

    it('returns a new object and notifies on change', async () => {
      const { media } = await startLive();
      const listener = vi.fn();
      const unsubscribe = media.subscribe(listener);
      const before = media.getSnapshot();

      media.setCameraOn(false);

      expect(listener).toHaveBeenCalled();
      expect(media.getSnapshot()).not.toBe(before);
      unsubscribe();
    });
  });

  describe('microphone mute (ADR 0007)', () => {
    it('muting keeps the same track with enabled = false, without getUserMedia', async () => {
      const { fake, media, first } = await startLive();
      const audio = tracksOf(first)[1];

      media.setMicOn(false);
      await flush();

      expect(audio?.enabled).toBe(false);
      expect(audio?.stopCalls).toBe(0);
      expect(audio?.readyState).toBe('live');
      expect(fake.calls).toHaveLength(1);
      expect(media.getSnapshot().micOn).toBe(false);
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio', 'video']);
    });

    it('unmuting enables the same track again', async () => {
      const { fake, media, first } = await startLive();
      const audio = tracksOf(first)[1];

      media.setMicOn(false);
      media.setMicOn(true);
      await flush();

      expect(audio?.enabled).toBe(true);
      expect(audio?.stopCalls).toBe(0);
      expect(fake.calls).toHaveLength(1);
      expect(media.getSnapshot().micOn).toBe(true);
    });

    it('rapid mute clicks never call getUserMedia', async () => {
      const { fake, media, first } = await startLive();

      for (let i = 0; i < 5; i += 1) {
        media.setMicOn(false);
        media.setMicOn(true);
      }
      media.setMicOn(false);
      await flush();

      expect(fake.calls).toHaveLength(1);
      expect(tracksOf(first)[1]?.enabled).toBe(false);
    });

    it('a recovered microphone track stays muted', async () => {
      const { fake, media, first } = await startLive();
      media.setMicOn(false);

      tracksOf(first)[1]?.end();
      await flush();
      const recovered = fake.pending()[0]?.grant();
      await flush();

      expect(recovered && tracksOf(recovered)[0]?.enabled).toBe(false);
      expect(media.getSnapshot().micOn).toBe(false);
    });

    it('muted before the first request: the first track starts muted', async () => {
      const { fake, media } = setup();
      media.setMicOn(false);
      media.start();
      await flush();
      const stream = fake.calls[0]?.grant();
      await flush();

      expect(stream && tracksOf(stream)[1]?.enabled).toBe(false);
    });

    it('turning the camera off keeps the mute state of the microphone', async () => {
      const { media, first } = await startLive();
      media.setMicOn(false);

      media.setCameraOn(false);
      await flush();

      expect(tracksOf(first)[1]?.enabled).toBe(false);
      expect(tracksOf(first)[1]?.stopCalls).toBe(0);
    });
  });

  describe('per-kind streams (for the preview and PR 6 level meter)', () => {
    it('audioStream keeps its reference while the microphone track is the same', async () => {
      const { fake, media } = await startLive();
      const audioStream = media.getSnapshot().audioStream;

      media.setCameraOn(false);
      await flush();
      media.setCameraOn(true);
      await flush();
      fake.pending()[0]?.grant();
      await flush();

      expect(audioStream).not.toBeNull();
      expect(media.getSnapshot().audioStream).toBe(audioStream);
    });

    it('audioStream changes when the microphone track changes', async () => {
      const { fake, media, first } = await startLive();
      const before = media.getSnapshot().audioStream;

      tracksOf(first)[1]?.end();
      await flush();
      expect(media.getSnapshot().audioStream).toBeNull();
      fake.pending()[0]?.grant();
      await flush();

      const after = media.getSnapshot().audioStream;
      expect(after).not.toBeNull();
      expect(after).not.toBe(before);
      expect(after && liveKinds(after)).toEqual(['audio']);
    });

    it('audioStream keeps its reference when muting (read micOn)', async () => {
      const { media } = await startLive();
      const before = media.getSnapshot().audioStream;

      media.setMicOn(false);

      expect(media.getSnapshot().micOn).toBe(false);
      expect(media.getSnapshot().audioStream).toBe(before);
    });

    it('videoStream keeps its reference while only the audio changes', async () => {
      const { fake, media, first } = await startLive();
      const videoStream = media.getSnapshot().videoStream;
      expect(videoStream).not.toBeNull();

      media.setMicOn(false);
      media.setMicOn(true);
      expect(media.getSnapshot().videoStream).toBe(videoStream);

      // A new microphone track (recovery) does not touch the video either.
      tracksOf(first)[1]?.end();
      await flush();
      fake.pending()[0]?.grant();
      await flush();
      expect(liveKinds(media.getSnapshot().stream)).toEqual(['audio', 'video']);
      expect(media.getSnapshot().videoStream).toBe(videoStream);
    });

    it('videoStream changes when the camera track changes', async () => {
      const { fake, media, first } = await startLive();
      const before = media.getSnapshot().videoStream;

      tracksOf(first)[0]?.end();
      await flush();
      expect(media.getSnapshot().videoStream).toBeNull();
      fake.pending()[0]?.grant();
      await flush();

      const after = media.getSnapshot().videoStream;
      expect(after).not.toBeNull();
      expect(after).not.toBe(before);
      expect(after && liveKinds(after)).toEqual(['video']);
    });
  });
});
