import cors from '@fastify/cors';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@teleconsulta/contracts';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { Server } from 'socket.io';
import {
  DEV_ALLOWED_ORIGINS,
  parseAllowedOrigins,
  type OriginMatcher,
} from './allowed-origins';
import { consultationRoutes } from './http/consultations';
import { healthRoutes } from './http/health';
import type { TurnProvider } from './ice/cloudflare-turn';
import { CredentialLimits } from './ice/credential-limits';
import { iceServersRoutes } from './ice/ice-servers-route';
import {
  ConsultationStore,
  systemClock,
  type Clock,
} from './rooms/consultation-store';
import { registerLobbyGateway } from './rooms/lobby-gateway';

/**
 * Largest Socket.IO message. Fits the biggest SDP the contracts accept
 * (60 000 characters) and keeps a client from sending megabytes.
 */
export const MAX_SOCKET_MESSAGE_BYTES = 64 * 1024;

export interface BuildAppOptions {
  logger?: FastifyServerOptions['logger'];
  /** Defaults to the local front ends (DEV_ALLOWED_ORIGINS). */
  isAllowedOrigin?: OriginMatcher;
  clock?: Clock;
  /** TURN credentials provider; null or absent means no TURN (local, CI). */
  turn?: TurnProvider | null;
  /** Tests pass a store to set up consultations directly. */
  store?: ConsultationStore;
  /** Tests pass smaller limits. */
  credentialLimits?: CredentialLimits;
}

/**
 * Builds the server without listening, so tests can use app.inject() or
 * listen on port 0.
 */
export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  const isAllowedOrigin =
    options.isAllowedOrigin ??
    parseAllowedOrigins(DEV_ALLOWED_ORIGINS, { production: false });
  const clock = options.clock ?? systemClock;
  const store = options.store ?? new ConsultationStore(clock);

  // Requests without an Origin header (curl, Railway's healthcheck) are not
  // browser cross-origin requests: CORS does not apply to them.
  app.register(cors, {
    origin: (origin, callback) => {
      callback(null, origin === undefined || isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST'],
  });
  app.register(healthRoutes);
  app.register(consultationRoutes, { store });
  app.register(iceServersRoutes, {
    store,
    turn: options.turn ?? null,
    limits: options.credentialLimits ?? new CredentialLimits(clock),
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(
    app.server,
    {
      serveClient: false,
      maxHttpBufferSize: MAX_SOCKET_MESSAGE_BYTES,
      cors: {
        origin: (origin, callback) => {
          callback(null, origin === undefined || isAllowedOrigin(origin));
        },
        methods: ['GET', 'POST'],
      },
      // CORS headers do not protect a WebSocket upgrade: browsers send the
      // Origin but do not enforce the answer. allowRequest rejects the
      // handshake itself.
      allowRequest: (request, callback) => {
        const origin = request.headers.origin;
        callback(null, origin === undefined || isAllowedOrigin(origin));
      },
    },
  );
  registerLobbyGateway(io, store, app.log);

  // Open WebSockets would keep app.close() waiting: close them first.
  app.addHook('preClose', async () => {
    io.disconnectSockets(true);
    io.engine.close();
  });

  return app;
}
