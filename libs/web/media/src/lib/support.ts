export interface MediaEnvironment {
  mediaDevices?: Pick<MediaDevices, 'getUserMedia'> | undefined;
  isSecureContext?: boolean;
}

/** The browser's own environment. Tests pass a fake one instead. */
export function defaultMediaEnvironment(): MediaEnvironment {
  return {
    mediaDevices: globalThis.navigator?.mediaDevices,
    isSecureContext: globalThis.isSecureContext,
  };
}

/**
 * getUserMedia only exists in secure contexts (https or localhost), and
 * older or embedded browsers may not have it at all.
 */
export function canRequestMedia(
  env: MediaEnvironment = defaultMediaEnvironment(),
): boolean {
  return (
    env.isSecureContext === true &&
    typeof env.mediaDevices?.getUserMedia === 'function'
  );
}
