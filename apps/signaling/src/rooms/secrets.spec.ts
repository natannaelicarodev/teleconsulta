import { SecretTokenSchema } from '@teleconsulta/contracts';
import { generateSecretToken, secretsMatch } from './secrets';

describe('generateSecretToken', () => {
  it('generates 32 random bytes as base64url', () => {
    const token = generateSecretToken();
    expect(SecretTokenSchema.safeParse(token).success).toBe(true);
    expect(generateSecretToken()).not.toBe(token);
  });
});

describe('secretsMatch', () => {
  it('matches equal secrets only', () => {
    const token = generateSecretToken();
    expect(secretsMatch(token, token)).toBe(true);
    expect(secretsMatch(token, generateSecretToken())).toBe(false);
  });

  it('does not throw for secrets of a different length', () => {
    const token = generateSecretToken();
    expect(secretsMatch(token, 'short')).toBe(false);
    expect(secretsMatch(token, `${token}${token}`)).toBe(false);
    expect(secretsMatch(token, '')).toBe(false);
  });
});
