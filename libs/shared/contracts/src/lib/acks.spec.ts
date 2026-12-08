import { AckSchema, JoinAckSchema } from './acks.js';

const TOKEN = 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA';

describe('AckSchema', () => {
  it('accepts success and every known error', () => {
    expect(AckSchema.safeParse({ ok: true }).success).toBe(true);
    for (const error of [
      'invalid-payload',
      'not-found',
      'forbidden',
      'room-full',
      'not-admitted',
    ]) {
      expect(AckSchema.safeParse({ ok: false, error }).success).toBe(true);
    }
  });

  it.each([
    { ok: false },
    { ok: false, error: 'boom' },
    { ok: 'true' },
    undefined,
  ])('rejects %j', (value) => {
    expect(AckSchema.safeParse(value).success).toBe(false);
  });
});

describe('JoinAckSchema', () => {
  it('accepts a patient join with a participant token', () => {
    expect(
      JoinAckSchema.safeParse({ ok: true, participantToken: TOKEN }).success,
    ).toBe(true);
  });

  it('accepts a doctor join without a token', () => {
    expect(JoinAckSchema.safeParse({ ok: true }).success).toBe(true);
  });

  it('rejects a malformed participant token', () => {
    expect(
      JoinAckSchema.safeParse({ ok: true, participantToken: 'short' }).success,
    ).toBe(false);
  });

  it('accepts a refused join', () => {
    expect(
      JoinAckSchema.safeParse({ ok: false, error: 'room-full' }).success,
    ).toBe(true);
  });
});
