import {
  ConsultationStatusResponseSchema,
  CreateConsultationResponseSchema,
  DisplayNameSchema,
  SecretTokenSchema,
} from './consultation.js';

const CONSULTATION_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
// 32 bytes as base64url, no padding.
const TOKEN = 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA';

describe('SecretTokenSchema', () => {
  it('accepts 32 bytes encoded as base64url', () => {
    expect(SecretTokenSchema.safeParse(TOKEN).success).toBe(true);
  });

  it.each([
    ['too short', TOKEN.slice(1)],
    ['too long', `${TOKEN}A`],
    ['padded', `${TOKEN}=`],
    ['standard base64 alphabet', `${TOKEN.slice(1)}+`],
    ['empty', ''],
  ])('rejects a token that is %s', (_label, value) => {
    expect(SecretTokenSchema.safeParse(value).success).toBe(false);
  });
});

describe('DisplayNameSchema', () => {
  it('trims the name', () => {
    expect(DisplayNameSchema.parse('  Maria Souza  ')).toBe('Maria Souza');
  });

  it('accepts composed emoji (zero-width joiner)', () => {
    // Woman health worker: U+1F469 U+200D U+2695 U+FE0F.
    expect(
      DisplayNameSchema.safeParse('Ana \u{1F469}\u200D\u2695\uFE0F').success,
    ).toBe(true);
  });

  it('accepts accents and 60 characters', () => {
    expect(DisplayNameSchema.safeParse('João Antônio').success).toBe(true);
    expect(DisplayNameSchema.safeParse('a'.repeat(60)).success).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['61 characters', 'a'.repeat(61)],
    ['a line break', 'Maria\nSouza'],
    ['a NUL character', 'Maria\u0000'],
    ['an escape sequence', '\u001b[31mMaria'],
    ['a right-to-left override', 'Maria\u202Eaicnerolf'],
    ['a left-to-right embedding', '\u202AMaria'],
    ['a bidirectional isolate', 'Maria\u2066Souza\u2069'],
  ])('rejects a name with %s', (_label, value) => {
    expect(DisplayNameSchema.safeParse(value).success).toBe(false);
  });
});

describe('REST responses', () => {
  it('validates the created consultation', () => {
    const body = { consultationId: CONSULTATION_ID, doctorKey: TOKEN };
    expect(CreateConsultationResponseSchema.parse(body)).toEqual(body);
  });

  it('rejects a created consultation without the doctor key', () => {
    expect(
      CreateConsultationResponseSchema.safeParse({
        consultationId: CONSULTATION_ID,
      }).success,
    ).toBe(false);
  });

  it('validates the consultation status', () => {
    const body = { consultationId: CONSULTATION_ID, status: 'open' };
    expect(ConsultationStatusResponseSchema.parse(body)).toEqual(body);
  });

  it('rejects an id that is not a UUID', () => {
    expect(
      ConsultationStatusResponseSchema.safeParse({
        consultationId: 'abc',
        status: 'open',
      }).success,
    ).toBe(false);
  });

  it('never returns the doctor key in the status', () => {
    const parsed = ConsultationStatusResponseSchema.parse({
      consultationId: CONSULTATION_ID,
      status: 'open',
      doctorKey: TOKEN,
    });
    expect(parsed).not.toHaveProperty('doctorKey');
  });
});
