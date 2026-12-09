import type { FastifyRequest, FastifyServerOptions } from 'fastify';

type LoggerOption = FastifyServerOptions['logger'];

/**
 * What a request log line records. Fastify's default also writes the client
 * address and port (remoteAddress, remotePort): personal data the project
 * does not need (LGPD). Headers, and so Authorization, never enter the log.
 */
export function serializeRequest(request: FastifyRequest): {
  method: string;
  url: string;
  hostname: string;
} {
  return {
    method: request.method,
    url: request.url,
    hostname: request.hostname,
  };
}

/**
 * Applies serializeRequest to any logger configuration. It wins over a `req`
 * serializer the caller passes, so no caller can bring the address back.
 * No logger stays no logger.
 */
export function withSafeRequestLog(logger: LoggerOption): LoggerOption {
  if (logger === undefined || logger === false) {
    return false;
  }
  const base = logger === true ? {} : logger;
  return {
    ...base,
    serializers: { ...base.serializers, req: serializeRequest },
  };
}
