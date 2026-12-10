import {
  expect,
  firefox,
  test,
  type Browser,
  type Page,
} from '@playwright/test';
import {
  createConsultation,
  enterWaitingRoom,
  openPatient,
  PATIENT_NAME,
} from './lobby-helpers';

/*
 * TEMPORARY diagnostic for the lobby-firefox failure in CI (PR #31): ICE
 * fails ~37 ms after "Admitir" in the Playwright container. It runs the real
 * doctor/patient flow twice, with the project's Firefox (A) and with a
 * Firefox whose host candidates are not hidden behind mDNS names (B), and
 * only reports: candidate counts by type and address shape (never an
 * address) and the ICE states seen. It asserts nothing.
 * Removed in the commit that fixes the cause.
 */

interface IceRecord {
  local: Record<string, number>;
  remote: Record<string, number>;
  states: string[];
}

interface DiagnosticWindow {
  __ice: IceRecord[];
}

/** Installed before the app: counts candidates as they happen. */
function instrumentPeerConnections(): void {
  const shapeOf = (address: string): string => {
    if (address.endsWith('.local')) return 'mdns';
    if (address === '127.0.0.1' || address === '::1') return 'loopback';
    if (address.includes(':')) {
      return address.toLowerCase().startsWith('fe80') ? 'ipv6-link' : 'ipv6';
    }
    return 'ipv4';
  };
  const keyOf = (line: string | undefined): string | null => {
    if (!line) return null;
    const parts = line.replace(/^a=/, '').split(' ');
    const typ = parts[parts.indexOf('typ') + 1] ?? '?';
    const protocol = (parts[2] ?? '?').toLowerCase();
    return `${typ}/${shapeOf(parts[4] ?? '')}/${protocol}`;
  };
  const count = (into: Record<string, number>, key: string | null) => {
    if (key) into[key] = (into[key] ?? 0) + 1;
  };
  const records: IceRecord[] = [];
  (window as unknown as DiagnosticWindow).__ice = records;
  const Native = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Native {
    readonly record: IceRecord = { local: {}, remote: {}, states: [] };
    constructor(configuration?: RTCConfiguration) {
      super(configuration);
      const record = this.record;
      records.push(record);
      this.addEventListener('icecandidate', (event) =>
        count(record.local, keyOf(event.candidate?.candidate)),
      );
      this.addEventListener('iceconnectionstatechange', () =>
        record.states.push(this.iceConnectionState),
      );
    }
    override addIceCandidate(
      candidate?: RTCIceCandidateInit | null,
    ): Promise<void> {
      count(this.record.remote, keyOf(candidate?.candidate));
      return super.addIceCandidate(candidate ?? undefined);
    }
  } as typeof RTCPeerConnection;
}

const readRecords = (page: Page) =>
  page.evaluate(() => (window as unknown as DiagnosticWindow).__ice);

const TERMINAL = ['connected', 'completed', 'failed', 'closed'];
const settled = (records: IceRecord[]) =>
  records.length > 0 &&
  records.every((record) =>
    record.states.some((state) => TERMINAL.includes(state)),
  );

async function runFlow(browser: Browser, baseURL: string) {
  const doctorContext = await browser.newContext({ baseURL });
  const doctor = await doctorContext.newPage();
  await doctor.addInitScript(instrumentPeerConnections);
  const link = await createConsultation(doctor);
  const patient = await openPatient(browser);
  await patient.addInitScript(instrumentPeerConnections);
  await enterWaitingRoom(patient, link);
  await expect(doctor.getByText(PATIENT_NAME, { exact: true })).toBeVisible();
  await doctor.getByRole('button', { name: 'Admitir' }).click();

  const outcome = await expect
    .poll(
      async () =>
        settled(await readRecords(doctor)) &&
        settled(await readRecords(patient)),
      { timeout: 15_000 },
    )
    .toBe(true)
    .then(
      () => 'settled',
      (error: unknown) => `not settled: ${String(error).split('\n')[0]}`,
    );
  const result = {
    outcome,
    doctor: await readRecords(doctor),
    patient: await readRecords(patient),
  };
  await patient.context().close();
  await doctorContext.close();
  return result;
}

test('ICE diagnostic (temporary): mDNS host candidates in the container', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000);
  const url = baseURL ?? 'http://localhost:4300';
  const roundA = await runFlow(browser, url);

  const projectPrefs = (
    testInfo.project.use.launchOptions as {
      firefoxUserPrefs?: Record<string, unknown>;
    }
  ).firefoxUserPrefs;
  const browserB = await firefox.launch({
    firefoxUserPrefs: {
      ...projectPrefs,
      'media.peerconnection.ice.obfuscate_host_addresses': false,
    },
  });
  const roundB = await runFlow(browserB, url);
  await browserB.close();

  const report = { A_projectPrefs: roundA, B_noObfuscation: roundB };
  // Only proves both rounds ran: the diagnostic reports, it does not judge.
  expect([roundA.outcome, roundB.outcome]).toEqual([
    expect.any(String),
    expect.any(String),
  ]);
  console.log(`ICE-DIAGNOSTIC ${JSON.stringify(report, null, 2)}`);
  await testInfo.attach('ice-diagnostic.json', {
    body: JSON.stringify(report, null, 2),
    contentType: 'application/json',
  });
});
