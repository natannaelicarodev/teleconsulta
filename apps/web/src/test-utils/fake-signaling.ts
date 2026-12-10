import type {
  DecisionResult,
  RequestResult,
  SignalingClient,
  SignalingClientEvent,
  SignalingClientListener,
  SignalingConnection,
} from '@teleconsulta/call-machine';
import { createFakePeerSessions } from '@teleconsulta/call-machine/testing';
import type {
  CallEndReason,
  ConsultationJoin,
  IceCandidate,
  MediaState,
  SessionDescription,
} from '@teleconsulta/contracts';
import type { SignalingConfig } from '@/features/consultations/SignalingConfigProvider';

export const TEST_SIGNALING_URL = 'http://signaling.test';

/** Signaling client double for component tests: the test plays the server. */
export class FakeSignalingClient implements SignalingClient {
  readonly joins: ConsultationJoin[] = [];
  readonly decisions: Array<{
    type: 'admit' | 'deny';
    consultationId: string;
  }> = [];
  /** Call requests, answered `ok` at once. */
  readonly callRequests: Array<
    | { type: 'description'; description: SessionDescription }
    | { type: 'candidate'; candidate: IceCandidate }
    | { type: 'media-state'; state: MediaState }
    | { type: 'end-call'; duration: number; reason: CallEndReason }
  > = [];
  closed = false;
  private connection: SignalingConnection = 'idle';
  private readonly listeners = new Set<SignalingClientListener>();
  private readonly pending: Array<(result: DecisionResult) => void> = [];

  constructor(readonly url: string) {}

  join(request: ConsultationJoin): void {
    this.joins.push(request);
  }

  admit(consultationId: string): Promise<DecisionResult> {
    return this.decide('admit', consultationId);
  }

  deny(consultationId: string): Promise<DecisionResult> {
    return this.decide('deny', consultationId);
  }

  sendDescription(description: SessionDescription): Promise<RequestResult> {
    this.callRequests.push({ type: 'description', description });
    return Promise.resolve({ ok: true });
  }

  sendCandidate(candidate: IceCandidate): Promise<RequestResult> {
    this.callRequests.push({ type: 'candidate', candidate });
    return Promise.resolve({ ok: true });
  }

  sendMediaState(state: MediaState): Promise<RequestResult> {
    this.callRequests.push({ type: 'media-state', state });
    return Promise.resolve({ ok: true });
  }

  endCall(duration: number, reason: CallEndReason): Promise<RequestResult> {
    this.callRequests.push({ type: 'end-call', duration, reason });
    return Promise.resolve({ ok: true });
  }

  getConnection(): SignalingConnection {
    return this.connection;
  }

  on(listener: SignalingClientListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    this.closed = true;
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  emit(event: SignalingClientEvent): void {
    if (event.type === 'connection') {
      this.connection = event.connection;
    }
    for (const listener of [...this.listeners]) {
      listener(event);
    }
  }

  /** Answers the oldest decision still waiting. */
  answer(result: DecisionResult): void {
    const resolve = this.pending.shift();
    if (!resolve) {
      throw new Error('no decision is waiting');
    }
    resolve(result);
  }

  private decide(
    type: 'admit' | 'deny',
    consultationId: string,
  ): Promise<DecisionResult> {
    this.decisions.push({ type, consultationId });
    return new Promise((resolve) => this.pending.push(resolve));
  }
}

/**
 * A SignalingConfig whose clients and peer sessions are fakes the test can
 * reach (jsdom has no RTCPeerConnection).
 */
export function createFakeSignaling(): {
  config: SignalingConfig;
  clients: FakeSignalingClient[];
  peers: ReturnType<typeof createFakePeerSessions>;
  /** The client created last; throws if none. */
  latest(): FakeSignalingClient;
} {
  const clients: FakeSignalingClient[] = [];
  const peers = createFakePeerSessions();
  return {
    clients,
    peers,
    config: {
      baseUrl: TEST_SIGNALING_URL,
      createClient: (url) => {
        const client = new FakeSignalingClient(url);
        clients.push(client);
        return client;
      },
      createPeerSession: peers.factory,
    },
    latest() {
      const client = clients[clients.length - 1];
      if (!client) {
        throw new Error('no signaling client was created');
      }
      return client;
    },
  };
}
