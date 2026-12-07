import { DEFAULT_PORT, parsePort } from './config';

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
