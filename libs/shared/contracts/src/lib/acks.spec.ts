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
      'rate-limited',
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
  describe('patient', () => {
    it.each(['waiting', 'admitted'])(
      'accepts a join that resumes the %s status',
      (status) => {
        expect(
          JoinAckSchema.safeParse({
            ok: true,
            role: 'patient',
            participantToken: TOKEN,
            status,
          }).success,
        ).toBe(true);
      },
    );

    it('requires the participant token and the status', () => {
      expect(
        JoinAckSchema.safeParse({
          ok: true,
          role: 'patient',
          status: 'waiting',
        }).success,
      ).toBe(false);
      expect(
        JoinAckSchema.safeParse({
          ok: true,
          role: 'patient',
          participantToken: TOKEN,
        }).success,
      ).toBe(false);
    });

    it('rejects a malformed token or an unknown status', () => {
      expect(
        JoinAckSchema.safeParse({
          ok: true,
          role: 'patient',
          participantToken: 'short',
          status: 'waiting',
        }).success,
      ).toBe(false);
      expect(
        JoinAckSchema.safeParse({
          ok: true,
          role: 'patient',
          participantToken: TOKEN,
          status: 'denied',
        }).success,
      ).toBe(false);
    });
  });

  describe('doctor', () => {
    it('accepts a join with no patient yet', () => {
      expect(
        JoinAckSchema.safeParse({ ok: true, role: 'doctor', patient: null })
          .success,
      ).toBe(true);
    });

    it.each(['waiting', 'admitted'])(
      'accepts a join with a %s patient',
      (status) => {
        expect(
          JoinAckSchema.safeParse({
            ok: true,
            role: 'doctor',
            patient: { name: 'Maria', status },
          }).success,
        ).toBe(true);
      },
    );

    it('requires the patient field, even when empty', () => {
      expect(
        JoinAckSchema.safeParse({ ok: true, role: 'doctor' }).success,
      ).toBe(false);
    });

    it('rejects an invalid patient name', () => {
      expect(
        JoinAckSchema.safeParse({
          ok: true,
          role: 'doctor',
          patient: { name: 'Maria\u202E', status: 'waiting' },
        }).success,
      ).toBe(false);
    });
  });

  it('rejects a success without a role', () => {
    expect(JoinAckSchema.safeParse({ ok: true }).success).toBe(false);
  });

  it('accepts a refused join', () => {
    expect(
      JoinAckSchema.safeParse({ ok: false, error: 'room-full' }).success,
    ).toBe(true);
  });
});
