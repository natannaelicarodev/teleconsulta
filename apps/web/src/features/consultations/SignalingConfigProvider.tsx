import {
  createSignalingClient,
  type PeerSessionFactory,
  type SignalingClient,
} from '@teleconsulta/call-machine';
import { createContext, useContext, type ReactNode } from 'react';
import { signalingUrl } from '@/lib/env';

/**
 * Where the signaling server is and how to talk to it. The default is the
 * real server of this build; tests provide a fake client and base URL.
 */
export interface SignalingConfig {
  baseUrl: string;
  createClient: (url: string) => SignalingClient;
  /**
   * Tests only: fake peer sessions. Without it the call machine uses the
   * real one (libs/web/webrtc), which the app never imports.
   */
  createPeerSession?: PeerSessionFactory;
}

const defaultConfig: SignalingConfig = {
  baseUrl: signalingUrl,
  createClient: (url) => createSignalingClient(url),
};

const SignalingConfigContext = createContext<SignalingConfig>(defaultConfig);

export function SignalingConfigProvider({
  value,
  children,
}: {
  value: SignalingConfig;
  children: ReactNode;
}) {
  return (
    <SignalingConfigContext.Provider value={value}>
      {children}
    </SignalingConfigContext.Provider>
  );
}

export function useSignalingConfig(): SignalingConfig {
  return useContext(SignalingConfigContext);
}
