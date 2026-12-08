import { act, fireEvent, screen } from '@testing-library/react';
import { stubFetch } from '@/test-utils/fake-fetch';
import { renderApp } from '@/test-utils/render-app';

const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const WAKING_TEXT = 'Acordando o servidor, isso pode levar alguns segundos…';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe('"Acordando o servidor" on the pages (fake clock)', () => {
  it('patient page: appears after 2 s without an answer, then the page goes on by itself', async () => {
    let awake = false;
    stubFetch((url) => {
      if (!awake) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return new Response(
        JSON.stringify(
          url.endsWith('/health')
            ? { status: 'ok' }
            : { consultationId: CONSULTATION_ID, status: 'open' },
        ),
        { status: 200 },
      );
    });
    renderApp(`/consulta/${CONSULTATION_ID}`);

    await advance(1_999);
    expect(screen.queryByText(WAKING_TEXT)).toBeNull();
    await advance(1);
    expect(screen.getByText(WAKING_TEXT)).toBeTruthy();

    awake = true;
    await advance(10_000);
    expect(screen.queryByText(WAKING_TEXT)).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Seu nome' })).toBeTruthy();
  });

  it('home: "Entrar como médico" shows it while the server wakes up', async () => {
    stubFetch(() => new Promise<Response>(() => undefined));
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar como médico' }));
    expect(screen.getByText('Criando a consulta…')).toBeTruthy();
    await advance(2_000);
    expect(screen.getByText(WAKING_TEXT)).toBeTruthy();
  });

  it('gives up after about a minute and "Tentar de novo" works', async () => {
    let awake = false;
    stubFetch((url) =>
      awake
        ? new Response(
            JSON.stringify(
              url.endsWith('/health')
                ? { status: 'ok' }
                : { consultationId: CONSULTATION_ID, status: 'open' },
            ),
            { status: 200 },
          )
        : Promise.reject(new TypeError('Failed to fetch')),
    );
    renderApp(`/consulta/${CONSULTATION_ID}`);

    await advance(70_000);
    expect(
      screen.getByText(/Não foi possível falar com o servidor/),
    ).toBeTruthy();

    awake = true;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await advance(100);
    expect(screen.getByRole('textbox', { name: 'Seu nome' })).toBeTruthy();
  });
});
