import { z } from 'zod';

/** STUN and TURN URL schemes a browser accepts in RTCIceServer.urls. */
const ICE_URL_PATTERN = /^(stun|turn|turns):[^\s]+$/;

export const IceServerUrlSchema = z
  .string()
  .max(512)
  .regex(ICE_URL_PATTERN, 'Expected a stun:, turn: or turns: URL');

/** One entry of RTCConfiguration.iceServers. Mirrors RTCIceServer. */
export const IceServerSchema = z.object({
  urls: z.union([IceServerUrlSchema, z.array(IceServerUrlSchema).min(1)]),
  username: z.string().max(512).optional(),
  credential: z.string().max(512).optional(),
});

export type IceServer = z.infer<typeof IceServerSchema>;

/**
 * Response of the signaling server's GET /ice-servers, and of Cloudflare's
 * generate-ice-servers endpoint, which uses the same shape. An empty list
 * is valid: without TURN configured (local, CI), two tabs on the same
 * machine still connect through their local candidates.
 */
export const IceServersResponseSchema = z.object({
  iceServers: z.array(IceServerSchema).max(10),
});

export type IceServersResponse = z.infer<typeof IceServersResponseSchema>;
