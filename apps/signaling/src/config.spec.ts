import { DEFAULT_PORT, isProductionEnvironment, parsePort } from './config';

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
