import {
  assertPublicSignalingUrl,
  DEFAULT_SIGNALING_URL,
  resolveSignalingUrl,
} from './signaling-url';

describe('resolveSignalingUrl', () => {
  it.each([undefined, '', '   '])(
    'falls back to the local server for %j',
    (value) => {
      expect(resolveSignalingUrl(value)).toBe(DEFAULT_SIGNALING_URL);
    },
  );

  it('returns the origin, without a trailing slash', () => {
    expect(resolveSignalingUrl('https://signal.example.com/')).toBe(
      'https://signal.example.com',
    );
    expect(resolveSignalingUrl('http://localhost:3000')).toBe(
      'http://localhost:3000',
    );
  });

  it.each(['not a url', 'ftp://example.com', 'mailto:someone@example.com'])(
    'refuses %j',
    (value) => {
      expect(() => resolveSignalingUrl(value)).toThrow(/VITE_SIGNALING_URL/);
    },
  );
});

describe('assertPublicSignalingUrl', () => {
  it('accepts a public https URL and returns its origin', () => {
    expect(
      assertPublicSignalingUrl('https://teleconsulta.up.railway.app/'),
    ).toBe('https://teleconsulta.up.railway.app');
  });

  it.each([undefined, '', '  '])('refuses a missing value (%j)', (value) => {
    expect(() => assertPublicSignalingUrl(value)).toThrow(/is required/);
  });

  it.each(['http://teleconsulta.up.railway.app', 'not a url', 'ws://x.com'])(
    'refuses %j, which is not https',
    (value) => {
      expect(() => assertPublicSignalingUrl(value)).toThrow(/https:\/\//);
    },
  );

  it.each([
    'https://localhost:3000',
    'https://LOCALHOST',
    'https://app.localhost',
    'https://127.0.0.1',
    'https://127.1.2.3:8443',
    'https://[::1]:3000',
    'https://0.0.0.0',
  ])('refuses %j, which points to this machine', (value) => {
    expect(() => assertPublicSignalingUrl(value)).toThrow(/localhost/);
  });
});
