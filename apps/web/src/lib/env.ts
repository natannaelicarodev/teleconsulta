import { resolveSignalingUrl } from './signaling-url';

/**
 * Origin of the signaling server for this build. Without VITE_SIGNALING_URL
 * (local, CI and E2E builds) it is http://localhost:3000; the deploy build
 * fails before getting here if the variable is not a public https:// URL
 * (vite.config.mts).
 */
export const signalingUrl = resolveSignalingUrl(
  import.meta.env.VITE_SIGNALING_URL,
);
