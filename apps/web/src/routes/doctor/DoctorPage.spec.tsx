import { focusManager } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SignalingClientEvent } from '@teleconsulta/call-machine';
import { saveDoctorKey } from '@/features/consultations/consultation-storage';
import { WAKE_FAILED_MESSAGE } from '@/features/server-wakeup/ServerWakeupNotice';
import { awakeServer, stubFetch } from '@/test-utils/fake-fetch';
import { createFakeMedia } from '@/test-utils/fake-media';
import type { FakeSignalingClient } from '@/test-utils/fake-signaling';
import { renderApp } from '@/test-utils/render-app';

const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const DOCTOR_KEY = 'k'.repeat(43);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function emit(client: FakeSignalingClient, event: SignalingClientEvent) {
  act(() => client.emit(event));
}

async function openDoctorPage() {
  saveDoctorKey(CONSULTATION_ID, DOCTOR_KEY);
  stubFetch(awakeServer([CONSULTATION_ID]));
  const app = renderApp(`/medico/${CONSULTATION_ID}`);
  await waitFor(() => expect(app.signaling.clients).toHaveLength(1));
  const client = app.signaling.latest();
  emit(client, { type: 'connection', connection: 'connected' });
  emit(client, {
    type: 'joined',
    ack: { ok: true, role: 'doctor', patient: null },
  });
  // The machine already has the event; wait for React to show it.
  await screen.findByText('Nenhum paciente na sala de espera ainda.');
  return { ...app, client };
}

const waitingRoomTitle = () =>
  screen.getByRole('heading', { level: 2, name: 'Sala de espera' });

function patientArrives(client: FakeSignalingClient) {
  emit(client, { type: 'patient-waiting', patientName: 'Maria Exemplo' });
}

describe('DoctorPage', () => {
  it('without the doctor key in this tab, explains it and never connects', () => {
    const calls = stubFetch(awakeServer([CONSULTATION_ID]));
    const { signaling } = renderApp(`/medico/${CONSULTATION_ID}`);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Consulta indisponível nesta aba',
      }),
    ).toBeTruthy();
    expect(calls).toHaveLength(0);
    expect(signaling.clients).toHaveLength(0);
  });

  it('joins as doctor with the key from the tab', async () => {
    const { client } = await openDoctorPage();
    expect(client.joins).toEqual([
      {
        consultationId: CONSULTATION_ID,
        role: 'doctor',
        displayName: 'Médico',
        doctorKey: DOCTOR_KEY,
      },
    ]);
    expect(
      screen.getByText('Nenhum paciente na sala de espera ainda.'),
    ).toBeTruthy();
  });

  it('shows the patient link, without the doctor key', async () => {
    await openDoctorPage();
    const link = screen.getByRole('textbox', { name: 'Link da consulta' });
    expect((link as HTMLInputElement).value).toBe(
      `${window.location.origin}/consulta/${CONSULTATION_ID}`,
    );
    expect((link as HTMLInputElement).value).not.toContain(DOCTOR_KEY);
    const open = screen.getByRole('link', {
      name: 'Abrir como paciente em nova aba',
    });
    expect(open.getAttribute('target')).toBe('_blank');
    expect(open.getAttribute('rel')).toContain('noopener');
  });

  it('"Copiar link" copies the link and says so', async () => {
    await openDoctorPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.origin}/consulta/${CONSULTATION_ID}`,
    );
    expect(screen.getByText('Link copiado')).toBeTruthy();
  });

  it('admits the waiting patient and shows "Conectando…" once the server agrees', async () => {
    const { client } = await openDoctorPage();
    patientArrives(client);
    expect(screen.getByText('Maria Exemplo')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Admitir' }));
    expect(client.decisions).toEqual([
      { type: 'admit', consultationId: CONSULTATION_ID },
    ]);
    const admit = screen.getByRole('button', { name: 'Admitir' });
    expect(admit.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(admit);
    expect(client.decisions).toHaveLength(1);

    await act(async () => client.answer({ ok: true }));
    expect(screen.getByText('Conectando…')).toBeTruthy();
  });

  it('denies the waiting patient', async () => {
    const { client } = await openDoctorPage();
    patientArrives(client);
    await userEvent.click(screen.getByRole('button', { name: 'Recusar' }));
    await act(async () => client.answer({ ok: true }));
    expect(
      screen.getByText('Nenhum paciente na sala de espera ainda.'),
    ).toBeTruthy();
  });

  it('shows the error when the admission fails', async () => {
    const { client } = await openDoctorPage();
    patientArrives(client);
    await userEvent.click(screen.getByRole('button', { name: 'Admitir' }));
    await act(async () => client.answer({ ok: false, error: 'not-admitted' }));
    expect(
      screen.getByText('O paciente não está mais na sala de espera.'),
    ).toBeTruthy();
  });

  it('shows "Conexão perdida, tentando reconectar" only while reconnecting', async () => {
    const { client } = await openDoctorPage();
    emit(client, { type: 'connection', connection: 'reconnecting' });
    expect(
      screen.getByText('Conexão perdida, tentando reconectar…'),
    ).toBeTruthy();
    emit(client, { type: 'connection', connection: 'connected' });
    expect(
      screen.queryByText('Conexão perdida, tentando reconectar…'),
    ).toBeNull();
  });

  it('leaving the page closes the client', async () => {
    const { client, unmount } = await openDoctorPage();
    unmount();
    expect(client.closed).toBe(true);
    expect(client.listenerCount()).toBe(0);
  });

  describe('focus never falls to <body> when the buttons leave', () => {
    it('does not take focus when the page opens', async () => {
      await openDoctorPage();
      expect(document.activeElement).toBe(document.body);
    });

    it('after "Admitir": focus on the waiting room title', async () => {
      const { client } = await openDoctorPage();
      patientArrives(client);
      await userEvent.click(screen.getByRole('button', { name: 'Admitir' }));
      await act(async () => client.answer({ ok: true }));
      expect(screen.getByText('Conectando…')).toBeTruthy();
      expect(document.activeElement).toBe(waitingRoomTitle());
    });

    it('after "Recusar": focus on the waiting room title', async () => {
      const { client } = await openDoctorPage();
      patientArrives(client);
      await userEvent.click(screen.getByRole('button', { name: 'Recusar' }));
      await act(async () => client.answer({ ok: true }));
      expect(document.activeElement).toBe(waitingRoomTitle());
    });

    it('when the patient leaves while "Admitir" has focus', async () => {
      const { client } = await openDoctorPage();
      patientArrives(client);
      screen.getByRole('button', { name: 'Admitir' }).focus();
      emit(client, { type: 'peer-left', reason: 'left' });
      expect(document.activeElement).toBe(waitingRoomTitle());
    });

    it('leaves focus alone when it is elsewhere on the page', async () => {
      const { client } = await openDoctorPage();
      const copy = screen.getByRole('button', { name: 'Copiar link' });
      copy.focus();
      patientArrives(client);
      emit(client, { type: 'peer-left', reason: 'left' });
      expect(document.activeElement).toBe(copy);
    });
  });

  describe('once the server answered, the waiting room stays open', () => {
    it('does not check the server again when the window regains focus', async () => {
      const app = await openDoctorPage();
      const calls = stubFetch(awakeServer([CONSULTATION_ID]));
      app.queryClient.invalidateQueries({ refetchType: 'none' });
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      focusManager.setFocused(undefined);
      expect(calls).toHaveLength(0);
    });

    it('a failed background check neither closes the client nor shows an error', async () => {
      const { client, queryClient } = await openDoctorPage();
      vi.useFakeTimers();
      stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));
      await act(async () => {
        const refetch = queryClient.refetchQueries();
        await vi.advanceTimersByTimeAsync(120_000);
        await refetch;
      });
      expect(
        queryClient.getQueryState(['health', 'http://signaling.test'])?.status,
      ).toBe('error');
      expect(client.closed).toBe(false);
      expect(screen.queryByText(WAKE_FAILED_MESSAGE)).toBeNull();
      expect(
        screen.getByText('Nenhum paciente na sala de espera ainda.'),
      ).toBeTruthy();
    });
  });
});

describe('DoctorPage during the call', () => {
  async function inCallWithMedia() {
    const media = createFakeMedia();
    saveDoctorKey(CONSULTATION_ID, DOCTOR_KEY);
    stubFetch(awakeServer([CONSULTATION_ID]));
    const app = renderApp(`/medico/${CONSULTATION_ID}`, {
      media: media.value,
    });
    await waitFor(() => expect(app.signaling.clients).toHaveLength(1));
    const tracks = await media.grant();
    const client = app.signaling.latest();
    emit(client, { type: 'connection', connection: 'connected' });
    // Reload after admitting: the join says the patient is admitted.
    emit(client, {
      type: 'joined',
      ack: {
        ok: true,
        role: 'doctor',
        patient: { name: 'Maria Exemplo', status: 'admitted' },
      },
    });
    await waitFor(() => expect(app.signaling.peers.sessions).toHaveLength(1));
    return { ...app, client, tracks };
  }

  it('starts the call as the impolite side and shows the provisional states', async () => {
    const { signaling } = await inCallWithMedia();
    expect(signaling.peers.latest().options.polite).toBe(false);
    expect(signaling.peers.latest().startCalls).toBe(1);
    expect(screen.getByText('Conectando…')).toBeTruthy();
    act(() => signaling.peers.latest().setState('connected'));
    expect(screen.getByText('Conectado')).toBeTruthy();
    act(() => signaling.peers.latest().setState('failed'));
    expect(screen.getByText('Reconectando…')).toBeTruthy();
  });

  it('turns the camera off when the call ends', async () => {
    const { client, signaling, tracks } = await inCallWithMedia();
    act(() => signaling.peers.latest().setState('connected'));
    emit(client, {
      type: 'call-ended',
      end: { duration: 5, reason: 'connection-lost' },
    });
    expect(screen.getByText('Chamada encerrada')).toBeTruthy();
    expect(tracks.length).toBeGreaterThan(0);
    expect(tracks.every((track) => track.readyState === 'ended')).toBe(true);
    expect(
      screen.queryByRole('heading', { name: 'Câmera e microfone' }),
    ).toBeNull();
  });
});
