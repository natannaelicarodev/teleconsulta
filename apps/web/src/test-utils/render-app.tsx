import { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppProviders } from '@/app/AppProviders';
import { routes } from '@/app/routes';
import {
  MediaEnvironmentProvider,
  type MediaEnvironmentValue,
} from '@/features/devices/MediaEnvironmentProvider';
import { createFakeSignaling } from './fake-signaling';

/**
 * Renders the app at `path` with a fresh QueryClient and fake signaling
 * clients and peer sessions. fetch must be stubbed by the test (stubFetch).
 * `media` gives the pages a fake camera and microphone.
 */
export function renderApp(
  path: string,
  {
    strict = false,
    media,
  }: { strict?: boolean; media?: MediaEnvironmentValue } = {},
) {
  const signaling = createFakeSignaling();
  const queryClient = new QueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const page = <RouterProvider router={router} />;
  const app = (
    <AppProviders queryClient={queryClient} signaling={signaling.config}>
      {media ? (
        <MediaEnvironmentProvider value={media}>
          {page}
        </MediaEnvironmentProvider>
      ) : (
        page
      )}
    </AppProviders>
  );
  const view = render(strict ? <StrictMode>{app}</StrictMode> : app);
  return { ...view, router, signaling, queryClient };
}
