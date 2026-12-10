import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SignalingClientEvent } from '@teleconsulta/call-machine';
import { loadParticipantToken } from '@/features/consultations/consultation-storage';
import { ROOM_FULL_MESSAGE } from '@/features/lobby/lobby-error-messages';
import { WAKE_FAILED_MESSAGE } from '@/features/server-wakeup/ServerWakeupNotice';
import { awakeServer, stubFetch } from '@/test-utils/fake-fetch';
import { createFakeMedia } from '@/test-utils/fake-media';
import type { FakeSignalingClient } from '@/test-utils/fake-signaling';
import { renderApp } from '@/test-utils/render-app';

const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const OTHER_ID = '7d4c2b1a-9e8f-4a3b-8c2d-1f0e9d8c7b6a';
const TOKEN = 't'.repeat(43);

const joined = (
  status: 'waiting' | 'admitted' = 'waiting',
): SignalingClientEvent => ({
  type: 'joined',
  ack: { ok: true, role: 'patient', participantToken: TOKEN, status },
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

async function openConsultation(options?: { strict?: boolean }) {
  stubFetch(awakeServer([CONSULTATION_ID]));
  const app = renderApp(`/consulta/${CONSULTATION_ID}`, options);
  await screen.findByRole('textbox', { name: 'Seu nome' });
  return app;
}

function emit(client: FakeSignalingClient, event: SignalingClientEvent) {
  act(() => client.emit(event));
}

async function joinAs(name: string) {
  const input = screen.getByRole('textbox', { name: 'Seu nome' });
  await userEvent.clear(input);
  await userEvent.type(input, name);
  await userEvent.click(
    screen.getByRole('button', { name: 'Entrar na sala de espera' }),
  );
}

describe('ConsultationPage (patient)', () => {
  it('says when the consultation does not exist', async () => {
    stubFetch(awakeServer([CONSULTATION_ID]));
    const { signaling } = renderApp(`/consulta/${OTHER_ID}`);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Consulta não encontrada ou expirada',
      }),
    ).toBeTruthy();
    expect(signaling.clients).toHaveLength(0);
  });

  it('treats a malformed id as not found, without asking the server', () => {
    const calls = stubFetch(awakeServer([]));
    renderApp('/consulta/123');
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Consulta não encontrada ou expirada',
      }),
    ).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('joins with the name, waits, and connects when admitted', async () => {
    const { signaling } = await openConsultation();
    const client = signaling.latest();
    expect(client.url).toBe('http://signaling.test');

    await joinAs('Maria Exemplo');
    expect(client.joins).toEqual([
      {
        consultationId: CONSULTATION_ID,
        role: 'patient',
        displayName: 'Maria Exemplo',
      },
    ]);
    expect(screen.getByText('Entrando na sala de espera…')).toBeTruthy();

    emit(client, { type: 'connection', connection: 'connected' });
    emit(client, joined());
    expect(screen.getByText('Aguardando o médico admitir você')).toBeTruthy();
    expect(loadParticipantToken(CONSULTATION_ID)).toBe(TOKEN);

    emit(client, { type: 'admitted' });
    expect(screen.getByText('Conectando…')).toBeTruthy();
  });

  it('refuses an empty name, focusing the field with the error', async () => {
    const { signaling } = await openConsultation();
    await joinAs('   ');
    const input = screen.getByRole('textbox', { name: 'Seu nome' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-describedby')).toBeTruthy();
    expect(
      screen.getByText(/Digite um nome com até 60 caracteres/),
    ).toBeTruthy();
    expect(signaling.latest().joins).toEqual([]);
  });

  it('room-full: explains the 60 s reservation and "Tentar de novo" joins again', async () => {
    const { signaling } = await openConsultation();
    const client = signaling.latest();
    await joinAs('Maria Exemplo');
    emit(client, { type: 'join-failed', error: 'room-full' });

    expect(
      screen.getByText(ROOM_FULL_MESSAGE).closest('[role="alert"]'),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole('button', { name: 'Tentar de novo' }),
    );
    expect(client.joins).toHaveLength(2);
    expect(screen.queryByText(ROOM_FULL_MESSAGE)).toBeNull();
  });

  it('denied: own screen with the focus on its title', async () => {
    const { signaling } = await openConsultation();
    const client = signaling.latest();
    await joinAs('Maria Exemplo');
    emit(client, joined());
    emit(client, { type: 'denied' });

    const title = screen.getByRole('heading', {
      level: 1,
      name: 'Entrada recusada',
    });
    expect(document.activeElement).toBe(title);
    expect(client.closed).toBe(true);
  });

  it('shows "Conexão perdida, tentando reconectar" only while reconnecting', async () => {
    const { signaling } = await openConsultation();
    const client = signaling.latest();
    await joinAs('Maria Exemplo');
    emit(client, { type: 'connection', connection: 'connected' });
    emit(client, joined());

    emit(client, { type: 'connection', connection: 'reconnecting' });
    expect(
      screen.getByText('Conexão perdida, tentando reconectar…'),
    ).toBeTruthy();
    expect(screen.getByText('Entrando na sala de espera…')).toBeTruthy();

    emit(client, { type: 'connection', connection: 'connected' });
    emit(client, joined());
    expect(
      screen.queryByText('Conexão perdida, tentando reconectar…'),
    ).toBeNull();
    expect(screen.getByText('Aguardando o médico admitir você')).toBeTruthy();
  });

  it('after a reload, joins with the saved token and name, so the seat is kept', async () => {
    const first = await openConsultation();
    await joinAs('Maria Exemplo');
    emit(first.signaling.latest(), joined());
    first.unmount();

    const second = await openConsultation();
    expect(
      (screen.getByRole('textbox', { name: 'Seu nome' }) as HTMLInputElement)
        .value,
    ).toBe('Maria Exemplo');
    await userEvent.click(
      screen.getByRole('button', { name: 'Entrar na sala de espera' }),
    );
    expect(second.signaling.latest().joins).toEqual([
      {
        consultationId: CONSULTATION_ID,
        role: 'patient',
        displayName: 'Maria Exemplo',
        participantToken: TOKEN,
      },
    ]);
  });

  it('leaving the page closes the client and removes its listeners', async () => {
    const { signaling, unmount } = await openConsultation();
    const client = signaling.latest();
    expect(client.listenerCount()).toBe(1);
    unmount();
    expect(client.closed).toBe(true);
    expect(client.listenerCount()).toBe(0);
  });

  it("StrictMode's double mount leaves one open client, and none after leaving", async () => {
    const { signaling, unmount } = await openConsultation({ strict: true });
    await waitFor(() =>
      expect(signaling.clients.filter((c) => !c.closed)).toHaveLength(1),
    );
    for (const client of signaling.clients.filter((c) => c.closed)) {
      expect(client.listenerCount()).toBe(0);
    }
    unmount();
    for (const client of signaling.clients) {
      expect(client.closed).toBe(true);
      expect(client.listenerCount()).toBe(0);
    }
  });

  describe('focus never falls to <body> when the form leaves', () => {
    it('after joining: focus on "Sala de espera"; after admitted: on "Consulta"', async () => {
      const { signaling } = await openConsultation();
      const client = signaling.latest();
      await joinAs('Maria Exemplo');
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 2, name: 'Sala de espera' }),
      );

      emit(client, joined());
      emit(client, { type: 'admitted' });
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 2, name: 'Consulta' }),
      );
    });

    it('room-full: focus on "Tentar de novo" when the form comes back', async () => {
      const { signaling } = await openConsultation();
      await joinAs('Maria Exemplo');
      emit(signaling.latest(), { type: 'join-failed', error: 'room-full' });
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Tentar de novo' }),
      );
    });

    it('does not take focus when the page opens', async () => {
      await openConsultation();
      expect(document.activeElement).toBe(document.body);
    });
  });

  it('a failed background check of the server or the consultation keeps the waiting room', async () => {
    const { signaling, queryClient } = await openConsultation();
    const client = signaling.latest();
    await joinAs('Maria Exemplo');
    emit(client, { type: 'connection', connection: 'connected' });
    emit(client, joined());

    vi.useFakeTimers();
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    await act(async () => {
      const refetch = queryClient.refetchQueries();
      await vi.advanceTimersByTimeAsync(120_000);
      await refetch;
    });
    expect(
      queryClient.getQueryState([
        'consultation',
        'http://signaling.test',
        CONSULTATION_ID,
      ])?.status,
    ).toBe('error');
    expect(client.closed).toBe(false);
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
    expect(screen.queryByText(WAKE_FAILED_MESSAGE)).toBeNull();
    expect(screen.getByText('Aguardando o médico admitir você')).toBeTruthy();
  });
});

describe('ConsultationPage (patient) during the call', () => {
  async function admittedWithMedia() {
    const media = createFakeMedia();
    stubFetch(awakeServer([CONSULTATION_ID]));
    const app = renderApp(`/consulta/${CONSULTATION_ID}`, {
      media: media.value,
    });
    await screen.findByRole('textbox', { name: 'Seu nome' });
    const tracks = await media.grant();
    const client = app.signaling.latest();
    await joinAs('Maria Exemplo');
    emit(client, { type: 'connection', connection: 'connected' });
    emit(client, joined());
    emit(client, { type: 'admitted' });
    await waitFor(() => expect(app.signaling.peers.sessions).toHaveLength(1));
    return { ...app, client, media, tracks };
  }

  it('sends the pre-call tracks to the call, without asking for the camera again', async () => {
    const { signaling, media, tracks } = await admittedWithMedia();
    const sent = signaling.peers.latest().tracks.at(-1);
    expect(sent?.video).toBe(tracks.find((track) => track.kind === 'video'));
    expect(sent?.audio).toBe(tracks.find((track) => track.kind === 'audio'));
    expect(media.fake.calls).toHaveLength(1);
  });

  it('shows the provisional call states and turns the camera off when the call ends', async () => {
    const { client, signaling, tracks } = await admittedWithMedia();
    expect(screen.getByText('Conectando…')).toBeTruthy();

    act(() => signaling.peers.latest().setState('connected'));
    expect(screen.getByText('Conectado')).toBeTruthy();
    act(() => signaling.peers.latest().setState('disconnected'));
    expect(screen.getByText('Reconectando…')).toBeTruthy();

    emit(client, {
      type: 'call-ended',
      end: { duration: 5, reason: 'hang-up' },
    });
    expect(screen.getByText('Chamada encerrada')).toBeTruthy();
    expect(tracks.length).toBeGreaterThan(0);
    expect(tracks.every((track) => track.readyState === 'ended')).toBe(true);
    expect(
      screen.queryByRole('heading', { name: 'Câmera e microfone' }),
    ).toBeNull();
    expect(signaling.peers.latest().closeCalls).toBe(1);
  });

  it('turns the camera off when the doctor denies the entry', async () => {
    const media = createFakeMedia();
    stubFetch(awakeServer([CONSULTATION_ID]));
    const { signaling } = renderApp(`/consulta/${CONSULTATION_ID}`, {
      media: media.value,
    });
    await screen.findByRole('textbox', { name: 'Seu nome' });
    const tracks = await media.grant();
    const client = signaling.latest();
    await joinAs('Maria Exemplo');
    emit(client, joined());
    emit(client, { type: 'denied' });
    expect(tracks.every((track) => track.readyState === 'ended')).toBe(true);
  });
});
