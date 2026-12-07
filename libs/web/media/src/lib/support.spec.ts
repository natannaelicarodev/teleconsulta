import { canRequestMedia } from './support.js';

const getUserMedia = () => Promise.reject(new Error('not used'));

describe('canRequestMedia', () => {
  it('is true in a secure context with getUserMedia', () => {
    expect(
      canRequestMedia({
        isSecureContext: true,
        mediaDevices: { getUserMedia },
      }),
    ).toBe(true);
  });

  it('is false in an insecure context', () => {
    expect(
      canRequestMedia({
        isSecureContext: false,
        mediaDevices: { getUserMedia },
      }),
    ).toBe(false);
  });

  it('is false without the MediaDevices API', () => {
    expect(
      canRequestMedia({ isSecureContext: true, mediaDevices: undefined }),
    ).toBe(false);
  });
});
