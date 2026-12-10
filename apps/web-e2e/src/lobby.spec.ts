import { expect, test, type Response } from '@playwright/test';
import { expectNoA11yViolations } from './axe';
import {
  createConsultation,
  enterWaitingRoom,
  liveRegion,
  controlSignalingNetwork,
  openPatient,
  PATIENT_NAME,
} from './lobby-helpers';

/*
 * Doctor and patient in two browser contexts, against the real signaling
 * server (second webServer in playwright.config.mts).
 */

/** GET /ice-servers, not its CORS preflight (OPTIONS). */
const isIceServersGet = (response: Response) =>
  response.url().includes('/ice-servers') &&
  response.request().method() === 'GET';

test.describe('waiting room', () => {
  test('patient enters through the link, doctor admits, both connect over WebRTC', async ({
    page: doctor,
    browser,
  }) => {
    const link = await createConsultation(doctor);
    expect(link).toMatch(/\/consulta\/[0-9a-f-]{36}$/);
    expect(new URL(doctor.url()).search).toBe('');

    const patient = await openPatient(browser);
    await enterWaitingRoom(patient, link);
    await expect(liveRegion(patient)).toHaveText('Você está na sala de espera');
    // The form left the screen: focus is on what replaced it, not on <body>.
    await expect(
      patient.getByRole('heading', { level: 2, name: 'Sala de espera' }),
    ).toBeFocused();

    await expect(doctor.getByText(PATIENT_NAME, { exact: true })).toBeVisible();
    await expect(liveRegion(doctor)).toHaveText(
      `Paciente ${PATIENT_NAME} entrou na sala de espera`,
    );
    // Both sides fetch GET /ice-servers cross-origin with a bearer token
    // (CORS preflight). Any failure falls back to STUN in silence and the
    // call still connects on localhost, so the status is checked here.
    const doctorIceServers = doctor.waitForResponse(isIceServersGet);
    const patientIceServers = patient.waitForResponse(isIceServersGet);

    // Keyboard only: Enter on "Admitir".
    await doctor.getByRole('button', { name: 'Admitir' }).focus();
    await doctor.keyboard.press('Enter');

    // 200 alone is not enough: without Access-Control-Allow-Origin the
    // browser hides the body from the page and the call drops to STUN.
    for (const [page, iceServers] of [
      [doctor, doctorIceServers],
      [patient, patientIceServers],
    ] as const) {
      const response = await iceServers;
      expect(response.status()).toBe(200);
      expect(response.headers()['access-control-allow-origin']).toBe(
        new URL(page.url()).origin,
      );
    }
    await expect(doctor.getByText('Conectado', { exact: true })).toBeVisible();
    await expect(
      doctor.getByRole('heading', { level: 2, name: 'Sala de espera' }),
    ).toBeFocused();
    await expect(liveRegion(doctor)).toHaveText('Paciente admitido');
    await expect(patient.getByText('Conectado', { exact: true })).toBeVisible();
    await expect(liveRegion(patient)).toHaveText('O médico admitiu você');
    await expect(
      patient.getByRole('heading', { level: 2, name: 'Consulta' }),
    ).toBeFocused();
  });

  test('doctor denies: the patient gets their own screen, focused on the title', async ({
    page: doctor,
    browser,
  }) => {
    const link = await createConsultation(doctor);
    const patient = await openPatient(browser);
    await enterWaitingRoom(patient, link);

    await doctor.getByRole('button', { name: 'Recusar' }).click();

    const title = patient.getByRole('heading', {
      level: 1,
      name: 'Entrada recusada',
    });
    await expect(title).toBeFocused();
    await expect(liveRegion(patient)).toHaveText('O médico recusou a entrada');
    await expect(
      doctor.getByText('Nenhum paciente na sala de espera ainda.'),
    ).toBeVisible();
    await expectNoA11yViolations(patient);
  });

  test('a consultation that does not exist', async ({ page }) => {
    await page.goto('/consulta/0b9f3c1e-6d2a-4f3b-9c8d-1e2f3a4b5c6d');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Consulta não encontrada ou expirada',
      }),
    ).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('patient closes the tab while waiting: the doctor is told', async ({
    page: doctor,
    browser,
  }) => {
    const link = await createConsultation(doctor);
    const patient = await openPatient(browser);
    await enterWaitingRoom(patient, link);
    await expect(doctor.getByText(PATIENT_NAME, { exact: true })).toBeVisible();

    await patient.close();

    await expect(liveRegion(doctor)).toHaveText(
      'Paciente saiu da sala de espera',
    );
    await expect(
      doctor.getByText('Nenhum paciente na sala de espera ainda.'),
    ).toBeVisible();
  });

  test('patient loses the connection and comes back to the waiting room by itself', async ({
    page: doctor,
    browser,
  }) => {
    const link = await createConsultation(doctor);
    const patient = await openPatient(browser);
    const network = await controlSignalingNetwork(patient);
    await enterWaitingRoom(patient, link);

    expect(await network.cut()).toBeGreaterThan(0);
    await expect(
      patient.getByText('Conexão perdida, tentando reconectar…'),
    ).toBeVisible();
    await expect(liveRegion(patient)).toHaveText(
      'Conexão perdida, tentando reconectar',
    );

    network.restore();
    await expect(
      patient.getByText('Aguardando o médico admitir você'),
    ).toBeVisible();
    await expect(patient.getByText(/já tem um paciente conectado/)).toHaveCount(
      0,
    );

    // Still the same seat: the doctor can admit them.
    await doctor.getByRole('button', { name: 'Admitir' }).click();
    await expect(patient.getByText('Conectado', { exact: true })).toBeVisible();
  });

  test('doctor reloads with a patient waiting: the notice comes back and admitting works', async ({
    page: doctor,
    browser,
  }) => {
    const link = await createConsultation(doctor);
    const patient = await openPatient(browser);
    await enterWaitingRoom(patient, link);
    await expect(doctor.getByText(PATIENT_NAME, { exact: true })).toBeVisible();

    await doctor.reload();

    await expect(doctor.getByText(PATIENT_NAME, { exact: true })).toBeVisible();
    await expect(liveRegion(doctor)).toHaveText(
      `Paciente ${PATIENT_NAME} entrou na sala de espera`,
    );
    await doctor.getByRole('button', { name: 'Admitir' }).click();
    await expect(patient.getByText('Conectado', { exact: true })).toBeVisible();
  });

  test('a slow /health shows "Acordando o servidor" until the server answers', async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/health', async (route) => {
      await answered;
      await route.continue();
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Entrar como médico' }).click();
    await expect(
      page.getByText('Acordando o servidor, isso pode levar alguns segundos…'),
    ).toBeVisible();
    await expect(liveRegion(page)).toHaveText('Acordando o servidor');

    release();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Consulta: médico' }),
    ).toBeVisible();
  });

  test('new screens have no accessibility violations', async ({
    page: doctor,
    browser,
  }) => {
    const link = await createConsultation(doctor);
    await expectNoA11yViolations(doctor);

    const patient = await openPatient(browser);
    await patient.goto(link);
    await expect(
      patient.getByRole('textbox', { name: 'Seu nome' }),
    ).toBeVisible();
    await expectNoA11yViolations(patient);

    await patient.getByRole('textbox', { name: 'Seu nome' }).fill(PATIENT_NAME);
    await patient
      .getByRole('button', { name: 'Entrar na sala de espera' })
      .click();
    await expect(
      patient.getByText('Aguardando o médico admitir você'),
    ).toBeVisible();
    await expectNoA11yViolations(patient);

    await expect(doctor.getByRole('button', { name: 'Admitir' })).toBeVisible();
    await expectNoA11yViolations(doctor);

    // The provisional call state (the call screen arrives in PR 5).
    await doctor.getByRole('button', { name: 'Admitir' }).click();
    await expect(doctor.getByText('Conectado', { exact: true })).toBeVisible();
    await expect(patient.getByText('Conectado', { exact: true })).toBeVisible();
    await expectNoA11yViolations(doctor);
    await expectNoA11yViolations(patient);
  });
});
