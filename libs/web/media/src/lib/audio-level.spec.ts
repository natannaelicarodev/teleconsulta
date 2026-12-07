import {
  FakeAudioContext,
  createFakeScheduler,
  fakeStream,
  FakeTrack,
  flush,
} from '../testing.js';
import {
  computeRmsLevel,
  createAudioLevelMeter,
  levelToSteps,
} from './audio-level.js';

/** Constant samples with this amplitude: RMS equals the amplitude. */
const tone = (amplitude: number, length = 1024) =>
  Array.from({ length }, () => amplitude);

describe('computeRmsLevel', () => {
  it('silence is 0', () => {
    expect(computeRmsLevel(tone(0))).toBe(0);
    expect(computeRmsLevel([])).toBe(0);
  });

  it('full scale (0 dBFS) is 1', () => {
    expect(computeRmsLevel(tone(1))).toBe(1);
  });

  it('maps -30 dBFS to the middle and clamps below -60 dBFS', () => {
    expect(computeRmsLevel(tone(10 ** (-30 / 20)))).toBeCloseTo(0.5);
    expect(computeRmsLevel(tone(10 ** (-80 / 20)))).toBe(0);
  });
});

describe('levelToSteps', () => {
  it('rounds to 0..10 steps', () => {
    expect(levelToSteps(0)).toBe(0);
    expect(levelToSteps(0.44)).toBe(4);
    expect(levelToSteps(0.46)).toBe(5);
    expect(levelToSteps(1.5)).toBe(10);
  });
});

describe('createAudioLevelMeter', () => {
  const stream = fakeStream(new FakeTrack('audio'));

  function setup(state: AudioContextState = 'running') {
    const context = new FakeAudioContext(state);
    const scheduler = createFakeScheduler();
    const gestureTarget = new EventTarget();
    const frames: number[] = [];
    const levels: number[] = [];
    const suspendedChanges: boolean[] = [];
    const meter = createAudioLevelMeter(stream, {
      createContext: () => context,
      scheduler,
      gestureTarget,
      onFrame: (level) => frames.push(level),
      onLevel: (level) => levels.push(level),
      onSuspendedChange: (suspended) => suspendedChanges.push(suspended),
    });
    return {
      context,
      scheduler,
      gestureTarget,
      frames,
      levels,
      suspendedChanges,
      meter,
    };
  }

  it('reads the stream every frame, but reports the level at most at 4 Hz', () => {
    const { context, scheduler, frames, levels } = setup();
    context.analyser.samples = tone(1);

    for (let i = 0; i < 30; i += 1) scheduler.frame(16); // ~480 ms

    expect(context.sources).toEqual([stream]);
    expect(frames).toHaveLength(30);
    expect(frames.every((level) => level === 1)).toBe(true);
    // t=16 ms, then every >= 250 ms: 16, 272.
    expect(levels).toEqual([1, 1]);
  });

  it('reports the peak since the last report, so short sounds show', () => {
    const { context, scheduler, levels } = setup();
    scheduler.frame(16); // first report, silence

    context.analyser.samples = tone(1);
    scheduler.frame(16); // a short beep between two reports
    context.analyser.samples = [];
    for (let i = 0; i < 15; i += 1) scheduler.frame(16);

    expect(levels).toEqual([0, 1]);
  });

  it('stop() cancels frames, disconnects and closes the context', () => {
    const { context, scheduler, meter, frames } = setup();

    meter.stop();
    scheduler.frame();

    expect(frames).toHaveLength(0);
    expect(scheduler.pendingFrames).toBe(0);
    expect(context.sourceDisconnected).toBe(true);
    expect(context.analyser.disconnected).toBe(true);
    expect(context.closeCalls).toBe(1);
  });

  describe('suspended context (autoplay rule)', () => {
    it('reports suspended and does not read while suspended', () => {
      const { meter, scheduler, frames, suspendedChanges } = setup('suspended');

      scheduler.frame();

      expect(meter.suspended).toBe(true);
      expect(suspendedChanges).toEqual([true]);
      expect(frames).toHaveLength(0);
    });

    it('the first click anywhere resumes it and starts reading', async () => {
      const { context, gestureTarget, meter, scheduler, frames } =
        setup('suspended');
      context.gestureAllowed = true;

      gestureTarget.dispatchEvent(new Event('click'));
      await flush();
      scheduler.frame();

      expect(context.resumeCalls).toBe(1);
      expect(meter.suspended).toBe(false);
      expect(frames).toHaveLength(1);
    });

    it('a key press also resumes it', async () => {
      const { context, gestureTarget, meter } = setup('suspended');
      context.gestureAllowed = true;

      gestureTarget.dispatchEvent(new Event('keydown'));
      await flush();

      expect(meter.suspended).toBe(false);
    });

    it('stays suspended if the browser refuses, and tries on the next gesture', async () => {
      const { context, gestureTarget, meter, suspendedChanges } =
        setup('suspended');

      gestureTarget.dispatchEvent(new Event('click'));
      await flush();
      expect(meter.suspended).toBe(true);

      context.gestureAllowed = true;
      await meter.resume();

      expect(context.resumeCalls).toBe(2);
      expect(meter.suspended).toBe(false);
      expect(suspendedChanges).toEqual([true, false]);
    });

    it('stops listening to gestures once running, and after stop()', async () => {
      const { context, gestureTarget, meter } = setup('suspended');
      context.gestureAllowed = true;
      gestureTarget.dispatchEvent(new Event('click'));
      await flush();

      gestureTarget.dispatchEvent(new Event('click'));
      meter.stop();
      gestureTarget.dispatchEvent(new Event('click'));
      await flush();

      expect(context.resumeCalls).toBe(1);
    });

    it('a context the browser suspends later shows the button again', () => {
      const { context, meter, suspendedChanges } = setup('running');

      context.setState('suspended');

      expect(meter.suspended).toBe(true);
      expect(suspendedChanges).toEqual([true]);
    });
  });
});
