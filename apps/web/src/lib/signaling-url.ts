/**
 * Address of the signaling server (apps/signaling). No DOM or Node
 * dependency: vite.config.mts imports it to check the deploy build.
 */

/** Used by local builds, CI builds and `npm run verify`. */
export const DEFAULT_SIGNALING_URL = 'http://localhost:3000';

function parseHttpUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // Not a URL at all: the callers turn null into their own error.
    return null;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
}

/**
 * The signaling server's origin, from VITE_SIGNALING_URL. Missing or empty
 * means the local server; anything else must be an http(s) URL.
 */
export function resolveSignalingUrl(value: string | undefined): string {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_SIGNALING_URL;
  }
  const url = parseHttpUrl(value.trim());
  if (url === null) {
    throw new Error(
      'VITE_SIGNALING_URL must be an http:// or https:// URL, such as https://example.up.railway.app.',
    );
  }
  return url.origin;
}

/** Hostnames that only reach the machine itself. */
function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    /^127(\.\d{1,3}){3}$/.test(host)
  );
}

/**
 * Check for the deploy build (deploy-web job, REQUIRE_PUBLIC_SIGNALING_URL):
 * throws, failing the build, unless VITE_SIGNALING_URL is a public https://
 * URL. Returns the origin.
 */
export function assertPublicSignalingUrl(value: string | undefined): string {
  if (value === undefined || value.trim() === '') {
    throw new Error(
      'VITE_SIGNALING_URL is required for the deploy build: set the repository variable VITE_SIGNALING_URL to the Railway URL (https://…).',
    );
  }
  const url = parseHttpUrl(value.trim());
  if (url === null || url.protocol !== 'https:') {
    throw new Error(
      'VITE_SIGNALING_URL must be an https:// URL for the deploy build.',
    );
  }
  if (isLocalHostname(url.hostname)) {
    throw new Error(
      'VITE_SIGNALING_URL points to this machine (localhost); the deploy build needs the public Railway URL.',
    );
  }
  return url.origin;
}
