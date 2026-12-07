import { createContext, useContext, type ReactNode } from 'react';
import type {
  AudioLevelMeterOptions,
  MediaEnvironment,
} from '@teleconsulta/media';

/**
 * What the media hooks use to reach the browser. Every field is optional:
 * an empty value means the real browser (getUserMedia, AudioContext,
 * localStorage, feature detection). Tests put fakes here to render whole
 * pages, for example with a virtual screen reader.
 */
export interface MediaEnvironmentValue {
  media?: MediaEnvironment;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  meterOptions?: Pick<
    AudioLevelMeterOptions,
    'createContext' | 'scheduler' | 'gestureTarget'
  >;
  outputSupported?: boolean;
}

const MediaEnvironmentContext = createContext<MediaEnvironmentValue>({});

export function MediaEnvironmentProvider({
  value,
  children,
}: {
  value: MediaEnvironmentValue;
  children: ReactNode;
}) {
  return (
    <MediaEnvironmentContext.Provider value={value}>
      {children}
    </MediaEnvironmentContext.Provider>
  );
}

/** The provided environment, or {} (the real browser) without a provider. */
export function useMediaEnvironment(): MediaEnvironmentValue {
  return useContext(MediaEnvironmentContext);
}
