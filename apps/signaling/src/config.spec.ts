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
    METERED_APP_NAME: 'teleconsulta-app',
    METERED_SECRET_KEY: 'metered-secret-key-value',
  };

  it('reads both variables', () => {
    expect(parseTurnConfig(both, { production: true })).toEqual({
      appName: 'teleconsulta-app',
      secretKey: 'metered-secret-key-value',
    });
  });

  it('without them: no TURN outside production, a startup error in production', () => {
    expect(parseTurnConfig({}, { production: false })).toBeNull();
    expect(() => parseTurnConfig({}, { production: true })).toThrow(
      /required in production/,
    );
    expect(() =>
      parseTurnConfig(
        { METERED_APP_NAME: ' ', METERED_SECRET_KEY: '' },
        { production: true },
      ),
    ).toThrow(/required in production/);
  });

  it('one variable without the other is always an error', () => {
    for (const production of [true, false]) {
      expect(() =>
        parseTurnConfig({ METERED_APP_NAME: 'app' }, { production }),
      ).toThrow(/Set both/);
      expect(() =>
        parseTurnConfig(
          { METERED_SECRET_KEY: 'metered-secret-key-value' },
          { production },
        ),
      ).toThrow(/Set both/);
    }
  });

  function messageOf(env: Record<string, string>): string {
    try {
      parseTurnConfig(env, { production: true });
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return '';
  }

  it.each(['evil.com/x', 'App', 'a.b', 'x'.repeat(64)])(
    'refuses the app name %s, which would change the URL host',
    (appName) => {
      const message = messageOf({ ...both, METERED_APP_NAME: appName });
      expect(message).toMatch(/METERED_APP_NAME has unexpected characters/);
      expect(message).not.toContain(appName);
      expect(message).not.toContain(both.METERED_SECRET_KEY);
    },
  );

  it.each(['short', 'with space inside-key', 'acentuação-na-chave'])(
    'refuses the key %s without echoing it',
    (secretKey) => {
      const message = messageOf({ ...both, METERED_SECRET_KEY: secretKey });
      expect(message).toMatch(/METERED_SECRET_KEY has an unexpected format/);
      expect(message).not.toContain(secretKey);
    },
  );
});
