import {
  FakeAudioElement,
  FakeTrack,
  createFakeMediaEnv,
  fakeStream,
  flush,
  tracksOf,
} from '../testing.js';
import type { LoopbackError } from './loopback.js';
import {
  createMicLoopback,
  setOutputDevice,
  supportsOutputSelection,
  testCaptureConstraints,
} from './loopback.js';

describe('supportsOutputSelection', () => {
  it('detects setSinkId by feature', () => {
    expect(supportsOutputSelection({ setSinkId: () => undefined })).toBe(true);
    expect(supportsOutputSelection({})).toBe(false);
    expect(supportsOutputSelection(undefined)).toBe(false);
  });
});

describe('testCaptureConstraints', () => {
  it('same device, noise suppression and gain as the call; no echo cancellation', () => {
    const track = new FakeTrack('audio', 'fifine');
    track.getSettings = () => ({
      deviceId: 'fifine',
      noiseSuppression: true,
      autoGainControl: false,
    });

    expect(
      testCaptureConstraints(track as unknown as MediaStreamTrack),
    ).toEqual({
      deviceId: { exact: 'fifine' },
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: false,
    });
  });

  it('keeps noise suppression and gain on when the browser does not report them', () => {
    const track = new FakeTrack('audio', '');

    expect(
      testCaptureConstraints(track as unknown as MediaStreamTrack),
    ).toEqual({
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: true,
    });
  });
});

describe('createMicLoopback', () => {
  function setup() {
    const fake = createFakeMediaEnv({ microphones: 2 });
    const mainTrack = new FakeTrack('audio', 'audioinput-1');
    const source = fakeStream(mainTrack);
    const element = new FakeAudioElement();
    const interruptions: LoopbackError[] = [];
    const loopback = createMicLoopback(source, element, {
      env: fake.env,
      onInterrupted: (error) => interruptions.push(error),
    });
    return { fake, mainTrack, source, element, interruptions, loopback };
  }

  /** Starts and grants the test capture; returns its track. */
  async function startGranted(ctx: ReturnType<typeof setup>) {
    const started = ctx.loopback.start();
    await flush();
    const testStream = ctx.fake.calls[0]?.grant();
    const result = await started;
    const testTrack = testStream ? tracksOf(testStream)[0] : undefined;
    return { result, testStream, testTrack };
  }

  it('opens a separate capture of the same microphone without echo cancellation', async () => {
    const ctx = setup();
    const { result, testStream } = await startGranted(ctx);

    expect(result).toEqual({ ok: true });
    expect(ctx.fake.calls[0]?.constraints).toEqual({
      audio: {
        deviceId: { exact: 'audioinput-1' },
        echoCancellation: false,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    expect(ctx.element.srcObject).toBe(testStream);
    expect(ctx.element.paused).toBe(false);
  });

  it("never touches the call's track", async () => {
    const ctx = setup();
    await startGranted(ctx);
    ctx.loopback.stop();

    expect(ctx.mainTrack.stopCalls).toBe(0);
    expect(ctx.mainTrack.enabled).toBe(true);
    expect(ctx.mainTrack.readyState).toBe('live');
  });

  describe('the test track is always stopped', () => {
    it('on stop()', async () => {
      const ctx = setup();
      const { testTrack } = await startGranted(ctx);

      ctx.loopback.stop();

      expect(testTrack?.stopCalls).toBe(1);
      expect(ctx.element.paused).toBe(true);
      expect(ctx.element.srcObject).toBeNull();
    });

    it('when stop() runs while the capture is still pending', async () => {
      const ctx = setup();
      const started = ctx.loopback.start();
      await flush();

      ctx.loopback.stop();
      const late = ctx.fake.calls[0]?.grant();

      expect(await started).toEqual({ ok: false, error: { kind: 'aborted' } });
      expect(late && tracksOf(late)[0]?.stopCalls).toBe(1);
      expect(ctx.element.srcObject).toBeNull();
    });

    it('when play() is blocked', async () => {
      const ctx = setup();
      ctx.element.playError = 'NotAllowedError';

      const { result, testTrack } = await startGranted(ctx);

      expect(result).toEqual({
        ok: false,
        error: { kind: 'playback-blocked' },
      });
      expect(testTrack?.stopCalls).toBe(1);
      expect(ctx.element.srcObject).toBeNull();
    });

    it('when start() runs again (new microphone)', async () => {
      const ctx = setup();
      const { testTrack: first } = await startGranted(ctx);

      const again = ctx.loopback.start();
      await flush();
      ctx.fake.calls[1]?.grant();
      await again;

      expect(first?.stopCalls).toBe(1);
      expect(ctx.fake.calls).toHaveLength(2);
    });

    it("when the call's track ends (one capture per device, iOS): reports and does not restart", async () => {
      const ctx = setup();
      const { testTrack } = await startGranted(ctx);

      ctx.mainTrack.end();

      expect(testTrack?.stopCalls).toBe(1);
      expect(ctx.element.srcObject).toBeNull();
      expect(ctx.interruptions).toEqual([{ kind: 'interrupted' }]);
      expect(ctx.fake.calls).toHaveLength(1);
    });

    it('when the test track itself ends', async () => {
      const ctx = setup();
      const { testTrack } = await startGranted(ctx);

      testTrack?.end();

      expect(ctx.element.srcObject).toBeNull();
      expect(ctx.interruptions).toEqual([{ kind: 'interrupted' }]);
      expect(ctx.mainTrack.stopCalls).toBe(0);
    });

    it('stops listening after stop(): a later ended event reports nothing', async () => {
      const ctx = setup();
      await startGranted(ctx);
      ctx.loopback.stop();

      ctx.mainTrack.end();

      expect(ctx.interruptions).toEqual([]);
    });
  });

  it('a capture that fails is a typed error, with nothing playing', async () => {
    const ctx = setup();
    const started = ctx.loopback.start();
    await flush();

    ctx.fake.calls[0]?.deny('NotReadableError');

    expect(await started).toEqual({
      ok: false,
      error: {
        kind: 'capture-failed',
        error: { kind: 'device-in-use', target: 'microphone' },
      },
    });
    expect(ctx.element.srcObject).toBeNull();
  });

  it('a source without a microphone track is an error, without a capture', async () => {
    const fake = createFakeMediaEnv();
    const loopback = createMicLoopback(fakeStream(), new FakeAudioElement(), {
      env: fake.env,
    });

    const result = await loopback.start();

    expect(result.ok).toBe(false);
    expect(fake.calls).toHaveLength(0);
  });

  it('switches the output device', async () => {
    const ctx = setup();

    await ctx.loopback.setOutputDevice('headset');

    expect(ctx.element.sinkId).toBe('headset');
  });
});

describe('setOutputDevice', () => {
  it('an output that is gone falls back to the default, without error', async () => {
    const element = new FakeAudioElement();
    element.sinkId = 'speakers';
    element.missingSinks.add('gone');

    await setOutputDevice(element, 'gone');

    expect(element.sinkId).toBe('');
  });

  it('does nothing where setSinkId does not exist', async () => {
    const element = {
      srcObject: null,
      play: () => Promise.resolve(),
      pause: () => undefined,
    };

    await expect(setOutputDevice(element, 'headset')).resolves.toBeUndefined();
  });
});
