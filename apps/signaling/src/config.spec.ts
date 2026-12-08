import {
  DEFAULT_PORT,
  isProductionEnvironment,
  parsePort,
  parseTurnConfig,
} from './config';

describe('parsePort', () => {
  it('defaults to 3000 when PORT is missing or empty', () => {
    expect(parsePort(undefined)).toBe(DEFAULT_PORT);
    expect(parsePort('')).toBe(DEFAULT_PORT);
  });

  it('parses a valid port', () => {
    expect(parsePort('8080')).toBe(8080);
  });

  it.each(['abc', '0', '65536', '3000.5', '-1'])(
    'rejects invalid value %s',
    (value) => {
      expect(() => parsePort(value)).toThrow(/Invalid PORT/);
    },
  );
});

describe('isProductionEnvironment', () => {
  it('is production with NODE_ENV=production', () => {
    expect(isProductionEnvironment({ NODE_ENV: 'production' })).toBe(true);
  });

  it('is production on Railway, even without NODE_ENV', () => {
    expect(
      isProductionEnvironment({
        RAILWAY_ENVIRONMENT_ID: '6f1c2b0a-0000-4000-8000-000000000000',
      }),
    ).toBe(true);
  });

  it.each([
    {},
    { NODE_ENV: 'development' },
    { NODE_ENV: 'test' },
    { RAILWAY_ENVIRONMENT_ID: '' },
  ])('is not production with %j', (env) => {
    expect(isProductionEnvironment(env)).toBe(false);
  });
});

describe('parseTurnConfig', () => {
  const both = {
    CLOUDFLARE_TURN_KEY_ID: 'abc123_-',
    CLOUDFLARE_TURN_API_TOKEN: 'secret-token',
  };

  it('reads both variables', () => {
    expect(parseTurnConfig(both, { production: true })).toEqual({
      keyId: 'abc123_-',
      apiToken: 'secret-token',
    });
  });

  it('without them: no TURN outside production, a startup error in production', () => {
    expect(parseTurnConfig({}, { production: false })).toBeNull();
    expect(() => parseTurnConfig({}, { production: true })).toThrow(
      /required in production/,
    );
    expect(() =>
      parseTurnConfig(
        { CLOUDFLARE_TURN_KEY_ID: ' ', CLOUDFLARE_TURN_API_TOKEN: '' },
        { production: true },
      ),
    ).toThrow(/required in production/);
  });

  it('one variable without the other is always an error', () => {
    for (const production of [true, false]) {
      expect(() =>
        parseTurnConfig({ CLOUDFLARE_TURN_KEY_ID: 'abc' }, { production }),
      ).toThrow(/both/);
      expect(() =>
        parseTurnConfig(
          { CLOUDFLARE_TURN_API_TOKEN: 'secret-token' },
          { production },
        ),
      ).toThrow(/both/);
    }
  });

  it('refuses a key id that would change the URL path, without echoing the token', () => {
    let message = '';
    try {
      parseTurnConfig(
        { ...both, CLOUDFLARE_TURN_KEY_ID: '../other' },
        { production: true },
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/unexpected characters/);
    expect(message).not.toContain('secret-token');
  });
});
