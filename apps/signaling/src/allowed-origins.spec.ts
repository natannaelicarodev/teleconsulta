import { parseAllowedOrigins } from './allowed-origins';

const PRODUCTION_ORIGINS =
  'https://teleconsulta-8cv.pages.dev,https://*.teleconsulta-8cv.pages.dev';

describe('parseAllowedOrigins', () => {
  describe('missing value', () => {
    it.each([undefined, '', '   '])(
      'stops the server in production (%j)',
      (value) => {
        expect(() => parseAllowedOrigins(value, { production: true })).toThrow(
          /ALLOWED_ORIGINS is required in production/,
        );
      },
    );

    it('falls back to the local front ends outside production', () => {
      const isAllowed = parseAllowedOrigins(undefined, { production: false });
      expect(isAllowed('http://localhost:4200')).toBe(true);
      expect(isAllowed('http://localhost:4300')).toBe(true);
      expect(isAllowed('https://teleconsulta-8cv.pages.dev')).toBe(false);
    });
  });

  describe('production origins', () => {
    const isAllowed = parseAllowedOrigins(PRODUCTION_ORIGINS, {
      production: true,
    });

    it.each([
      'https://teleconsulta-8cv.pages.dev',
      'https://feat-signaling-lobby.teleconsulta-8cv.pages.dev',
      'https://3f2b8c1e.teleconsulta-8cv.pages.dev',
    ])('allows %s', (origin) => {
      expect(isAllowed(origin)).toBe(true);
    });

    it.each([
      ['a misleading suffix', 'https://teleconsulta-8cv.pages.dev.evil.com'],
      ['a lookalike domain', 'https://evilteleconsulta-8cv.pages.dev'],
      [
        'two levels under the wildcard',
        'https://a.b.teleconsulta-8cv.pages.dev',
      ],
      ['http when the rule is https', 'http://teleconsulta-8cv.pages.dev'],
      ['http on a preview', 'http://x.teleconsulta-8cv.pages.dev'],
      ['another port', 'https://teleconsulta-8cv.pages.dev:8443'],
      ['a path', 'https://teleconsulta-8cv.pages.dev/'],
      ['userinfo', 'https://user@teleconsulta-8cv.pages.dev'],
      ['the opaque null origin', 'null'],
      ['an empty origin', ''],
      ['localhost', 'http://localhost:4200'],
    ])('rejects %s', (_label, origin) => {
      expect(isAllowed(origin)).toBe(false);
    });
  });

  describe('invalid entries', () => {
    it.each([
      ['a two-level wildcard', 'https://*.*.teleconsulta-8cv.pages.dev'],
      ['a wildcard in the middle', 'https://a.*.pages.dev'],
      ['a bare wildcard', 'https://*'],
      ['a wildcard on a single label', 'https://*.dev'],
      ['a path', 'https://teleconsulta-8cv.pages.dev/app'],
      ['another scheme', 'ftp://teleconsulta-8cv.pages.dev'],
      ['no scheme', 'teleconsulta-8cv.pages.dev'],
    ])('stops the server for %s', (_label, value) => {
      expect(() => parseAllowedOrigins(value, { production: false })).toThrow(
        /Invalid ALLOWED_ORIGINS entry/,
      );
    });
  });

  it('ignores spaces and empty entries in the list', () => {
    const isAllowed = parseAllowedOrigins(
      ' https://a.example.com , ,http://localhost:4200 ',
      { production: true },
    );
    expect(isAllowed('https://a.example.com')).toBe(true);
    expect(isAllowed('http://localhost:4200')).toBe(true);
  });
});
