import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 32 random bytes as base64url (43 characters), as SecretTokenSchema expects. */
export function generateSecretToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Compares two secrets in constant time. Hashing first gives both sides the
 * same length: timingSafeEqual throws on buffers of different sizes, and a
 * length check before it would leak the secret's length.
 */
export function secretsMatch(expected: string, received: string): boolean {
  const expectedHash = createHash('sha256').update(expected).digest();
  const receivedHash = createHash('sha256').update(received).digest();
  return timingSafeEqual(expectedHash, receivedHash);
}
