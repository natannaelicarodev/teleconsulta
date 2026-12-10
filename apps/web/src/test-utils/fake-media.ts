import {
  FakeAudioContext,
  createFakeMediaEnv,
  createFakeScheduler,
  flush,
  tracksOf,
  type FakeTrack,
} from '@teleconsulta/media/testing';
import { act } from '@testing-library/react';
import { onTestFinished } from 'vitest';
import type { MediaEnvironmentValue } from '@/features/devices/MediaEnvironmentProvider';

/**
 * A fake camera and microphone for page tests (renderApp's `media`), with
 * the audio meter and the <audio>/<video> methods jsdom lacks. Call it
 * inside a test: the methods are restored when the test finishes.
 */
export function createFakeMedia() {
  const prototype = HTMLMediaElement.prototype;
  for (const name of ['play', 'pause', 'setSinkId'] as const) {
    const original = Object.getOwnPropertyDescriptor(prototype, name);
    Object.defineProperty(prototype, name, {
      configurable: true,
      value: () => Promise.resolve(),
    });
    // Put jsdom's own method back (or nothing, for setSinkId) after the test.
    onTestFinished(() => {
      if (original) {
        Object.defineProperty(prototype, name, original);
      } else {
        Reflect.deleteProperty(prototype, name);
      }
    });
  }
  const fake = createFakeMediaEnv();
  const context = new FakeAudioContext('running');
  const value: MediaEnvironmentValue = {
    media: fake.env,
    meterOptions: {
      createContext: () => context,
      scheduler: createFakeScheduler(),
      gestureTarget: new EventTarget(),
    },
    storage: { getItem: () => null, setItem: () => undefined },
  };
  return {
    fake,
    value,
    /** Grants the first getUserMedia (camera and microphone); returns its tracks. */
    async grant(): Promise<FakeTrack[]> {
      let tracks: FakeTrack[] = [];
      await act(async () => {
        const stream = fake.calls[0]?.grant();
        tracks = stream ? tracksOf(stream) : [];
        await flush();
        await flush();
      });
      return tracks;
    },
  };
}
