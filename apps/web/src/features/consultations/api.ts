import {
  ConsultationStatusResponseSchema,
  CreateConsultationResponseSchema,
  HealthResponseSchema,
  type ConsultationStatusResponse,
  type CreateConsultationResponse,
  type HealthResponse,
} from '@teleconsulta/contracts';

/**
 * Why a request to the signaling server failed.
 *
 * - `network`: no answer (server asleep or unreachable, CORS refused).
 * - `capacity`: the server has too many open consultations (503).
 * - `http`: any other unexpected status.
 * - `invalid-response`: the body is not what the contracts say.
 */
export type ApiErrorKind = 'network' | 'capacity' | 'http' | 'invalid-response';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  /** The original failure (fetch or JSON error), for debugging. */
  readonly cause: unknown;

  constructor(kind: ApiErrorKind, message: string, cause?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.cause = cause;
  }
}

interface Validator<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error: unknown) {
    throw new ApiError('network', `No answer from ${url}`, error);
  }
}

async function parseBody<T>(
  response: Response,
  schema: Validator<T>,
): Promise<T> {
  let body: unknown;
  try {
    body = await response.json();
  } catch (error: unknown) {
    throw new ApiError('invalid-response', 'The body is not JSON', error);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError('invalid-response', 'Unexpected response body');
  }
  return parsed.data;
}

/** GET /health: answers once the server is awake. */
export async function fetchHealth(
  baseUrl: string,
  signal?: AbortSignal,
): Promise<HealthResponse> {
  const response = await send(`${baseUrl}/health`, { signal });
  if (!response.ok) {
    throw new ApiError('http', `GET /health answered ${response.status}`);
  }
  return parseBody(response, HealthResponseSchema);
}

/** POST /consultations: the doctor creates a consultation. */
export async function createConsultation(
  baseUrl: string,
): Promise<CreateConsultationResponse> {
  const response = await send(`${baseUrl}/consultations`, { method: 'POST' });
  if (response.status === 503) {
    throw new ApiError('capacity', 'Too many open consultations');
  }
  if (response.status !== 201) {
    throw new ApiError(
      'http',
      `POST /consultations answered ${response.status}`,
    );
  }
  return parseBody(response, CreateConsultationResponseSchema);
}

/** GET /consultations/:id: the consultation, or null when it does not exist. */
export async function fetchConsultation(
  baseUrl: string,
  consultationId: string,
  signal?: AbortSignal,
): Promise<ConsultationStatusResponse | null> {
  const response = await send(
    `${baseUrl}/consultations/${encodeURIComponent(consultationId)}`,
    { signal },
  );
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new ApiError(
      'http',
      `GET /consultations/:id answered ${response.status}`,
    );
  }
  return parseBody(response, ConsultationStatusResponseSchema);
}
