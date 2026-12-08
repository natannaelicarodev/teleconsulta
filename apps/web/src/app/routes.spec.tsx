import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { loadDoctorKey } from '@/features/consultations/consultation-storage';
import { awakeServer, jsonResponse, stubFetch } from '@/test-utils/fake-fetch';
import { renderApp } from '@/test-utils/render-app';
import { AppProviders } from './AppProviders';
import { routes } from './routes';

const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const DOCTOR_KEY = 'k'.repeat(43);

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('routes', () => {
  it('renders the home page at /', () => {
    renderApp('/');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Teleconsulta' }),
    ).toBeTruthy();
  });

  it('works with the default providers, without a signaling override', () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    expect(
      screen.getByRole('button', { name: 'Entrar como médico' }),
    ).toBeTruthy();
  });

  it('navigates from home to the pre-call page', async () => {
    const { router } = renderApp('/');
    await userEvent.click(
      screen.getByRole('link', { name: 'Testar câmera e microfone' }),
    );
    expect(router.state.location.pathname).toBe('/pre-chamada');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Pré-chamada' }),
    ).toBeTruthy();
  });

  it('renders the not-found page for an unknown path', () => {
    renderApp('/nao-existe');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Página não encontrada' }),
    ).toBeTruthy();
  });

  describe('Entrar como médico', () => {
    it('wakes the server, creates the consultation and opens the doctor page with the key kept in the tab', async () => {
      const calls = stubFetch(
        awakeServer([CONSULTATION_ID], {
          consultationId: CONSULTATION_ID,
          doctorKey: DOCTOR_KEY,
        }),
      );
      const { router } = renderApp('/');

      await userEvent.click(
        screen.getByRole('button', { name: 'Entrar como médico' }),
      );

      await screen.findByRole('heading', {
        level: 1,
        name: 'Consulta: médico',
      });
      expect(router.state.location.pathname).toBe(`/medico/${CONSULTATION_ID}`);
      expect(router.state.location.search).toBe('');
      expect(loadDoctorKey(CONSULTATION_ID)).toBe(DOCTOR_KEY);
      expect(
        calls.map((call) => `${call.method} ${new URL(call.url).pathname}`),
      ).toEqual(expect.arrayContaining(['GET /health', 'POST /consultations']));
    });

    it('explains a full server and lets the doctor try again with the same button', async () => {
      let full = true;
      stubFetch((url, init) => {
        if (url.endsWith('/health')) {
          return jsonResponse(200, { status: 'ok' });
        }
        if (init?.method === 'POST' && full) {
          return jsonResponse(503, { error: 'capacity' });
        }
        return jsonResponse(201, {
          consultationId: CONSULTATION_ID,
          doctorKey: DOCTOR_KEY,
        });
      });
      const { router } = renderApp('/');
      const button = screen.getByRole('button', { name: 'Entrar como médico' });

      await userEvent.click(button);
      expect((await screen.findByRole('alert')).textContent).toContain(
        'limite de consultas abertas',
      );

      full = false;
      await userEvent.click(button);
      await screen.findByRole('heading', {
        level: 1,
        name: 'Consulta: médico',
      });
      expect(router.state.location.pathname).toBe(`/medico/${CONSULTATION_ID}`);
    });

    it('ignores clicks while the consultation is being created', async () => {
      let release: (() => void) | undefined;
      const calls = stubFetch(async (url) => {
        if (url.endsWith('/health')) {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          return jsonResponse(200, { status: 'ok' });
        }
        return jsonResponse(201, {
          consultationId: CONSULTATION_ID,
          doctorKey: DOCTOR_KEY,
        });
      });
      renderApp('/');
      const button = screen.getByRole('button', { name: 'Entrar como médico' });

      await userEvent.click(button);
      await userEvent.click(button);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(button);

      await act(async () => release?.());
      await screen.findByRole('heading', {
        level: 1,
        name: 'Consulta: médico',
      });
      expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    });
  });
});
