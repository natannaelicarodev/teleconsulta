/** True when the browser exposes the native WebRTC API. */
export function isWebRtcSupported(): boolean {
  return typeof globalThis.RTCPeerConnection === 'function';
}
