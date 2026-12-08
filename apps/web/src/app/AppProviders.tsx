import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import {
  SignalingConfigProvider,
  type SignalingConfig,
} from '@/features/consultations/SignalingConfigProvider';

/**
 * Providers every page needs. Tests pass their own QueryClient and a fake
 * signaling client; the app uses the defaults.
 */
export function AppProviders({
  children,
  queryClient,
  signaling,
}: {
  children: ReactNode;
  queryClient?: QueryClient;
  signaling?: SignalingConfig;
}) {
  const [client] = useState(() => queryClient ?? new QueryClient());
  const content = (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return signaling ? (
    <SignalingConfigProvider value={signaling}>
      {content}
    </SignalingConfigProvider>
  ) : (
    content
  );
}

export default AppProviders;
