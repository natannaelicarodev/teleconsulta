import type {
  DecisionResult,
  SignalingClient,
  SignalingClientEvent,
  SignalingClientListener,
  SignalingConnection,
} from '@teleconsulta/call-machine';
import type { ConsultationJoin } from '@teleconsulta/contracts';
import type { SignalingConfig } from '@/features/consultations/SignalingConfigProvider';

export const TEST_SIGNALING_URL = 'http://signaling.test';

/** Signaling client double for component tests: the test plays the server. */
export class FakeSignalingClient implements SignalingClient {
  readonly joins: ConsultationJoin[] = [];
  readonly decisions: Array<{
    type: 'admit' | 'deny';
    consultationId: string;
  }> = [];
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

/** A SignalingConfig whose clients are fakes the test can reach. */
export function createFakeSignaling(): {
  config: SignalingConfig;
  clients: FakeSignalingClient[];
  /** The client created last; throws if none. */
  latest(): FakeSignalingClient;
} {
  const clients: FakeSignalingClient[] = [];
  return {
    clients,
    config: {
      baseUrl: TEST_SIGNALING_URL,
      createClient: (url) => {
        const client = new FakeSignalingClient(url);
        clients.push(client);
        return client;
      },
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
