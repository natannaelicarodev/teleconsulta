/** Browser capabilities the media lib depends on. Injectable for tests. */
export interface MediaEnvironment {
  mediaDevices?: Pick<MediaDevices, 'getUserMedia'> | undefined;
  isSecureContext?: boolean;
}

/**
 * True when getUserMedia can be called: secure context (HTTPS or localhost)
 * and the MediaDevices API is present.
 */
export function canRequestMedia(
  env: MediaEnvironment = {
    mediaDevices: globalThis.navigator?.mediaDevices,
    isSecureContext: globalThis.isSecureContext,
  },
): boolean {
  return (
    env.isSecureContext === true &&
    typeof env.mediaDevices?.getUserMedia === 'function'
  );
}
