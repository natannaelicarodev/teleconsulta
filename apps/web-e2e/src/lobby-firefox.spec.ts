import { expect, test } from '@playwright/test';
import {
  createConsultation,
  enterWaitingRoom,
  openPatient,
  PATIENT_NAME,
} from './lobby-helpers';

// Main waiting-room flow in Firefox (project "firefox").
test('waiting room in Firefox: link, waiting, admitted', async ({
  page: doctor,
  browser,
}) => {
  const link = await createConsultation(doctor);
  const patient = await openPatient(browser);
  await enterWaitingRoom(patient, link);

  await expect(doctor.getByText(PATIENT_NAME, { exact: true })).toBeVisible();
  await doctor.getByRole('button', { name: 'Admitir' }).click();

  await expect(doctor.getByText('Conectando…')).toBeVisible();
  await expect(patient.getByText('Conectando…')).toBeVisible();
});
