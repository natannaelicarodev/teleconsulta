import { isWebRtcSupported } from './support.js';

describe('isWebRtcSupported', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns false when RTCPeerConnection is missing', () => {
    vi.stubGlobal('RTCPeerConnection', undefined);
    expect(isWebRtcSupported()).toBe(false);
  });

  it('returns true when RTCPeerConnection exists', () => {
    vi.stubGlobal('RTCPeerConnection', class {});
    expect(isWebRtcSupported()).toBe(true);
  });
});
