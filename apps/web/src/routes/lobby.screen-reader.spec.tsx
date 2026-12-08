import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { virtual } from '@guidepup/virtual-screen-reader';
import type { SignalingClientEvent } from '@teleconsulta/call-machine';
import { saveDoctorKey } from '@/features/consultations/consultation-storage';
import { awakeServer, stubFetch } from '@/test-utils/fake-fetch';
import type { FakeSignalingClient } from '@/test-utils/fake-signaling';
import { renderApp } from '@/test-utils/render-app';

/*
 * Waiting-room announcements with a virtual screen reader
 * (@guidepup/virtual-screen-reader, ADR 0008): "polite: …" is what the
 * live region says. The real NVDA run is the screen-reader workflow.
 */

const CONSULTATION_ID = '0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d';
const TOKEN = 't'.repeat(43);

afterEach(async () => {
  await virtual.stop();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function emit(client: FakeSignalingClient, event: SignalingClientEvent) {
  act(() => client.emit(event));
}

const spoken = async () => virtual.spokenPhraseLog();

async function count(phrase: string): Promise<number> {
  return (await spoken()).filter((p) => p === phrase).length;
}

async function doctorPage() {
  saveDoctorKey(CONSULTATION_ID, 'k'.repeat(43));
  stubFetch(awakeServer([CONSULTATION_ID]));
  const app = renderApp(`/medico/${CONSULTATION_ID}`);
  await virtual.start({ container: document.body });
  await waitFor(() => expect(app.signaling.clients).toHaveLength(1));
  const client = app.signaling.latest();
  emit(client, { type: 'connection', connection: 'connected' });
  emit(client, {
    type: 'joined',
    ack: { ok: true, role: 'doctor', patient: null },
  });
  await screen.findByText('Nenhum paciente na sala de espera ainda.');
  return client;
}

async function patientInLobby() {
  stubFetch(awakeServer([CONSULTATION_ID]));
  const app = renderApp(`/consulta/${CONSULTATION_ID}`);
  await virtual.start({ container: document.body });
  await userEvent.type(
    await screen.findByRole('textbox', { name: 'Seu nome' }),
    'Maria Exemplo',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Entrar na sala de espera' }),
  );
  const client = app.signaling.latest();
  emit(client, { type: 'connection', connection: 'connected' });
  emit(client, {
    type: 'joined',
    ack: {
      ok: true,
      role: 'patient',
      participantToken: TOKEN,
      status: 'waiting',
    },
  });
  return client;
}

describe('waiting room announcements (virtual screen reader)', () => {
  it('doctor: patient arrives, is admitted', async () => {
    const client = await doctorPage();
    emit(client, { type: 'patient-waiting', patientName: 'Maria Exemplo' });
    await waitFor(async () =>
      expect(await spoken()).toContain(
        'polite: Paciente Maria Exemplo entrou na sala de espera',
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Admitir' }));
    await act(async () => client.answer({ ok: true }));
    await waitFor(async () =>
      expect(await spoken()).toContain('polite: Paciente admitido'),
    );
  });

  it('doctor: patient leaves; connection lost', async () => {
    const client = await doctorPage();
    emit(client, { type: 'patient-waiting', patientName: 'Maria Exemplo' });
    emit(client, { type: 'peer-left', reason: 'disconnected' });
    await waitFor(async () =>
      expect(await spoken()).toContain(
        'polite: Paciente saiu da sala de espera',
      ),
    );

    emit(client, { type: 'connection', connection: 'reconnecting' });
    await waitFor(async () =>
      expect(await spoken()).toContain(
        'polite: Conexão perdida, tentando reconectar',
      ),
    );
  });

  it('a re-render does not announce the same message again', async () => {
    const client = await doctorPage();
    emit(client, { type: 'patient-waiting', patientName: 'Maria Exemplo' });
    const phrase = 'polite: Paciente Maria Exemplo entrou na sala de espera';
    await waitFor(async () => expect(await count(phrase)).toBe(1));

    // Re-renders without a change of what is announced: an error in the
    // alert region, and a connection event that changes nothing.
    emit(client, { type: 'invalid-message', event: 'lobby:admitted' });
    emit(client, { type: 'connection', connection: 'connected' });
    await screen.findByText(/Não foi possível falar com o servidor/);
    expect(await count(phrase)).toBe(1);
  });

  it('patient: in the waiting room, admitted', async () => {
    const client = await patientInLobby();
    await waitFor(async () =>
      expect(await spoken()).toContain('polite: Você está na sala de espera'),
    );
    emit(client, { type: 'admitted' });
    await waitFor(async () =>
      expect(await spoken()).toContain('polite: O médico admitiu você'),
    );
  });

  it('patient: denied', async () => {
    const client = await patientInLobby();
    emit(client, { type: 'denied' });
    await waitFor(async () =>
      expect(await spoken()).toContain('polite: O médico recusou a entrada'),
    );
  });
});
