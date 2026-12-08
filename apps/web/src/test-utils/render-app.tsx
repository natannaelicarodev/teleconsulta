import { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppProviders } from '@/app/AppProviders';
import { routes } from '@/app/routes';
import { createFakeSignaling } from './fake-signaling';

/**
 * Renders the app at `path` with a fresh QueryClient and fake signaling
 * clients. fetch must be stubbed by the test (stubFetch).
 */
export function renderApp(path: string, { strict = false } = {}) {
  const signaling = createFakeSignaling();
  const queryClient = new QueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const app = (
    <AppProviders queryClient={queryClient} signaling={signaling.config}>
      <RouterProvider router={router} />
    </AppProviders>
  );
  const view = render(strict ? <StrictMode>{app}</StrictMode> : app);
  return { ...view, router, signaling, queryClient };
}
