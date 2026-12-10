import { networkInterfaces } from 'node:os';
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
 * fails ~37 ms after "Admitir" in the Playwright container, and run
 * 48582284575 showed zero local candidates with and without mDNS
 * obfuscation. This run adds the container's interfaces (as seen by Node),
 * signaling and gathering states, the end of gathering, the transceivers in
 * the offer, and two rounds with loopback candidates on.
 * It only reports shapes and counts, never an address, and judges nothing.
 * Removed in the commit that fixes the cause.
 */

interface IceRecord {
  local: Record<string, number>;
  remote: Record<string, number>;
  ice: string[];
  signaling: string[];
  gathering: string[];
  gatheringDone: boolean;
  offers: { transceivers: number; dataChannels: number }[];
}

type Prefs = Record<string, string | number | boolean>;

interface DiagnosticWindow {
  __ice: IceRecord[];
}

/** Installed before the app: records each event as it happens. */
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
    readonly record: IceRecord = {
      local: {},
      remote: {},
      ice: [],
      signaling: [],
      gathering: [],
      gatheringDone: false,
      offers: [],
    };
    dataChannels = 0;
    constructor(configuration?: RTCConfiguration) {
      super(configuration);
      const record = this.record;
      records.push(record);
      this.addEventListener('icecandidate', (event) => {
        if (event.candidate === null || event.candidate.candidate === '') {
          record.gatheringDone = true;
        }
        count(record.local, keyOf(event.candidate?.candidate));
      });
      this.addEventListener('iceconnectionstatechange', () =>
        record.ice.push(this.iceConnectionState),
      );
      this.addEventListener('signalingstatechange', () =>
        record.signaling.push(this.signalingState),
      );
      this.addEventListener('icegatheringstatechange', () =>
        record.gathering.push(this.iceGatheringState),
      );
    }
    override createDataChannel(
      label: string,
      options?: RTCDataChannelInit,
    ): RTCDataChannel {
      this.dataChannels += 1;
      return super.createDataChannel(label, options);
    }
    // Perfect negotiation calls setLocalDescription() without arguments:
    // from "stable" it creates the offer.
    override setLocalDescription(
      description?: RTCLocalSessionDescriptionInit,
    ): Promise<void> {
      if (this.signalingState === 'stable') {
        this.record.offers.push({
          transceivers: this.getTransceivers().length,
          dataChannels: this.dataChannels,
        });
      }
      return super.setLocalDescription(description);
    }
    override addIceCandidate(
      candidate?: RTCIceCandidateInit | null,
    ): Promise<void> {
      count(this.record.remote, keyOf(candidate?.candidate));
      return super.addIceCandidate(candidate ?? undefined);
    }
  } as unknown as typeof RTCPeerConnection;
}

/** The container's interfaces as Node sees them: shapes only. */
function interfaceShapes() {
  return Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    (entries ?? []).map((entry) => ({
      name,
      family: entry.family,
      internal: entry.internal,
      linkLocal: entry.address.toLowerCase().startsWith('fe80'),
    })),
  );
}

const readRecords = (page: Page) =>
  page.evaluate(() => (window as unknown as DiagnosticWindow).__ice);

const TERMINAL = ['connected', 'completed', 'failed', 'closed'];
const settled = (records: IceRecord[]) =>
  records.length > 0 &&
  records.every((record) =>
    record.ice.some((state) => TERMINAL.includes(state)),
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
      () => 'timeout',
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

async function runWithPrefs(
  baseURL: string,
  projectPrefs: Prefs | undefined,
  extra: Prefs,
) {
  const browser = await firefox.launch({
    firefoxUserPrefs: { ...projectPrefs, ...extra },
  });
  const result = await runFlow(browser, baseURL);
  await browser.close();
  return result;
}

test('ICE diagnostic (temporary): Firefox candidates in the container', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(240_000);
  const url = baseURL ?? 'http://localhost:4300';
  const projectPrefs = (
    testInfo.project.use.launchOptions as {
      firefoxUserPrefs?: Prefs;
    }
  ).firefoxUserPrefs;
  const noObfuscation = {
    'media.peerconnection.ice.obfuscate_host_addresses': false,
  };
  const loopback = { 'media.peerconnection.ice.loopback': true };

  const report = {
    interfaces: interfaceShapes(),
    A_projectPrefs: await runFlow(browser, url),
    B_noObfuscation: await runWithPrefs(url, projectPrefs, noObfuscation),
    C_loopback: await runWithPrefs(url, projectPrefs, loopback),
    D_loopbackNoObfuscation: await runWithPrefs(url, projectPrefs, {
      ...loopback,
      ...noObfuscation,
    }),
  };
  // Only proves the rounds ran: the diagnostic reports, it does not judge.
  expect(Object.keys(report)).toHaveLength(5);
  console.log(`ICE-DIAGNOSTIC ${JSON.stringify(report)}`);
  await testInfo.attach('ice-diagnostic.json', {
    body: JSON.stringify(report, null, 2),
    contentType: 'application/json',
  });
});
