import {
  ConsultationIdSchema,
  SecretTokenSchema,
  type IceServersResponse,
} from '@teleconsulta/contracts';
import type { FastifyInstance } from 'fastify';
import type { ConsultationStore } from '../rooms/consultation-store';
import {
  PUBLIC_STUN_SERVERS,
  TurnCredentialsError,
  type TurnProvider,
} from './cloudflare-turn';
import type { CredentialLimits } from './credential-limits';

export interface IceServersRouteOptions {
  store: ConsultationStore;
  /** null without TURN configured (local, CI, E2E). */
  turn: TurnProvider | null;
  limits: CredentialLimits;
}

/**
 * The credential travels in the Authorization header, never in the URL:
 * Fastify logs request URLs.
 */
function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer (\S+)$/.exec(header ?? '');
  const token = SecretTokenSchema.safeParse(match?.[1]);
  return token.success ? token.data : null;
}

/**
 * GET /ice-servers?consultationId=… with `Authorization: Bearer <doctorKey
 * or participantToken>` (ADR 0011). Short-lived TURN credentials, only for
 * the doctor or the patient of a consultation whose patient is admitted.
 */
export async function iceServersRoutes(
  app: FastifyInstance,
  { store, turn, limits }: IceServersRouteOptions,
): Promise<void> {
  app.get('/ice-servers', async (request, reply) => {
    // Credentials must never sit in a browser or proxy cache.
    reply.header('Cache-Control', 'no-store');

    const credential = bearerToken(request.headers.authorization);
    if (credential === null) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const query = request.query as Record<string, unknown> | undefined;
    const id = ConsultationIdSchema.safeParse(query?.['consultationId']);
    if (!id.success) {
      return reply.code(404).send({ error: 'not-found' });
    }
    const consultationId = id.data;
    const access = store.authorizeIceServers(consultationId, credential);
    if (!access.ok) {
      return reply
        .code(access.error === 'not-found' ? 404 : 403)
        .send({ error: access.error });
    }
    const { role } = access;

    if (turn === null) {
      const body: IceServersResponse = { iceServers: [] };
      return body;
    }

    const limit = limits.take(consultationId);
    if (!limit.ok) {
      app.log.warn({ consultationId, role }, 'turn credentials rate limited');
      return reply
        .code(429)
        .header('Retry-After', String(limit.retryAfterSeconds))
        .send({ error: 'rate-limited' });
    }

    try {
      const iceServers = await turn.generate();
      app.log.info({ consultationId, role }, 'turn credentials issued');
      const body: IceServersResponse = { iceServers };
      return body;
    } catch (error) {
      // Only the reason is logged: never the token or Cloudflare's body.
      const reason =
        error instanceof TurnCredentialsError ? error.reason : 'unexpected';
      app.log.warn({ consultationId, role, reason }, 'turn-credentials-failed');
      // STUN alone still connects on many networks; refusing would fail all.
      const body: IceServersResponse = { iceServers: PUBLIC_STUN_SERVERS };
      return body;
    }
  });
}
