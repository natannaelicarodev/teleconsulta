import {
  createSignalingClient,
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
