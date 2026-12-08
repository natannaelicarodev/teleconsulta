import { IceServersResponseSchema } from './ice-servers.js';

describe('IceServersResponseSchema', () => {
  it("accepts Cloudflare's response shape", () => {
    const result = IceServersResponseSchema.safeParse({
      iceServers: [
        {
          urls: [
            'stun:stun.cloudflare.com:3478',
            'stun:stun.cloudflare.com:443',
          ],
        },
        {
          urls: [
            'turn:turn.cloudflare.com:3478?transport=udp',
            'turns:turn.cloudflare.com:443?transport=tcp',
          ],
          username: 'user',
          credential: 'secret',
        },
      ],
    });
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
