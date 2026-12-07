import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from './routes';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

describe('routes', () => {
  it('renders the home page at /', () => {
    renderAt('/');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Teleconsulta' }),
    ).toBeTruthy();
  });

  it('navigates from home to the pre-call page', async () => {
    const router = renderAt('/');
    await userEvent.click(
      screen.getByRole('link', { name: 'Testar câmera e microfone' }),
    );
    expect(router.state.location.pathname).toBe('/pre-chamada');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Pré-chamada' }),
    ).toBeTruthy();
  });

  it('renders the not-found page for an unknown path', () => {
    renderAt('/nao-existe');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Página não encontrada' }),
    ).toBeTruthy();
  });
});
