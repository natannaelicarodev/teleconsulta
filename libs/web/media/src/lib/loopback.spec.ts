import { FakeAudioElement, FakeTrack, fakeStream } from '../testing.js';
import {
  createMicLoopback,
  setOutputDevice,
  supportsOutputSelection,
} from './loopback.js';

const stream = fakeStream(new FakeTrack('audio'));

describe('supportsOutputSelection', () => {
  it('detects setSinkId by feature', () => {
    expect(supportsOutputSelection({ setSinkId: () => undefined })).toBe(true);
    expect(supportsOutputSelection({})).toBe(false);
    expect(supportsOutputSelection(undefined)).toBe(false);
  });
});

describe('createMicLoopback', () => {
  it('start plays the microphone; stop pauses and releases it', async () => {
    const element = new FakeAudioElement();
    const loopback = createMicLoopback(stream, element);

    expect(await loopback.start()).toEqual({ ok: true });
    expect(element.srcObject).toBe(stream);
    expect(element.paused).toBe(false);

    loopback.stop();
    expect(element.paused).toBe(true);
    expect(element.srcObject).toBeNull();
  });

  it('play() blocked by the autoplay rule is a typed error', async () => {
    const element = new FakeAudioElement();
    element.playError = 'NotAllowedError';

    const result = await createMicLoopback(stream, element).start();

    expect(result).toEqual({ ok: false, error: { kind: 'playback-blocked' } });
    expect(element.srcObject).toBeNull();
  });

  it('a late rejection after a new start does not clear the new one', async () => {
    const element = new FakeAudioElement();
    let rejectFirst: (error: Error) => void = () => undefined;
    element.play = () =>
      new Promise<void>((_, reject) => {
        rejectFirst = reject;
      });
    const loopback = createMicLoopback(stream, element);
    const first = loopback.start();

    loopback.stop();
    element.play = () => Promise.resolve();
    await loopback.start();
    const abort = new Error('interrupted');
    abort.name = 'AbortError';
    rejectFirst(abort);
    await first;

    expect(element.srcObject).toBe(stream);
  });

  it('switches the output device', async () => {
    const element = new FakeAudioElement();
    const loopback = createMicLoopback(stream, element);

    await loopback.setOutputDevice('headset');

    expect(element.sinkId).toBe('headset');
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
