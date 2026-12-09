import { IceServersResponseSchema } from './ice-servers.js';

describe('IceServersResponseSchema', () => {
  it('accepts what GET /ice-servers sends: our STUN and Metered TURN', () => {
    const result = IceServersResponseSchema.safeParse({
      iceServers: [
        { urls: 'stun:stun.cloudflare.com:3478' },
        {
          urls: [
            'turn:relay.metered.ca:80',
            'turn:relay.metered.ca:80?transport=tcp',
            'turn:relay.metered.ca:443?transport=tcp',
          ],
          username: 'user',
          credential: 'secret',
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts Metered's list (a bare array) through the shape", () => {
    const result = IceServersResponseSchema.shape.iceServers.safeParse([
      { urls: 'stun:relay.metered.ca:80' },
      { urls: 'turn:relay.metered.ca:80', username: 'u', credential: 'c' },
      {
        urls: 'turn:relay.metered.ca:443?transport=tcp',
        username: 'u',
        credential: 'c',
      },
    ]);
    expect(result.success).toBe(true);
  });

  it('accepts a single URL and an empty list', () => {
    expect(
      IceServersResponseSchema.safeParse({
        iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
      }).success,
    ).toBe(true);
    expect(IceServersResponseSchema.safeParse({ iceServers: [] }).success).toBe(
      true,
    );
  });

  it('refuses other URL schemes and empty URL lists', () => {
    for (const urls of [
      'https://turn.example.com',
      ['stun:ok.example.com', 'javascript:alert(1)'],
      [],
      'turn: with spaces',
    ]) {
      expect(
        IceServersResponseSchema.safeParse({ iceServers: [{ urls }] }).success,
      ).toBe(false);
    }
  });

  it('refuses a missing list', () => {
    expect(IceServersResponseSchema.safeParse({}).success).toBe(false);
  });
});
