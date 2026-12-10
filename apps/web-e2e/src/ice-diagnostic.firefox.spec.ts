import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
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
 * signaling and gathering states, the end of gathering and the transceivers
 * in the offer. Run 48625027392 showed gathering never starts, loopback on
 * or off. This run adds Firefox's own log, filtered and masked (L), and two
 * socket-process variations: its sandbox off (E) and WebRTC networking out
 * of the socket process (F), and only the transport moved out (G).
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

/*
 * Firefox's own log (MOZ_LOG) goes to a temporary directory outside the
 * Playwright output (the report artifact is public) and is deleted after
 * reading. Only error/warning-like lines leave it, with SDP and candidate
 * lines dropped and every address, mDNS name and port masked.
 */
const LOG_MODULES =
  'signaling:5,mtransport:5,jsep:3,SocketProcess:5,StunAddrsRequest:5,PeerConnectionImpl:5';
const INTERESTING =
  /error|fail|warn|sandbox|socket ?process|unable|could not|denied|abort|crash|no (local )?addr|gather|stunaddr|addrs|interface|local addr/i;
const SECRET =
  /candidate|a=|ice-ufrag|ice-pwd|fingerprint|ufrag|pwd|username|password|credential|realm|nonce/i;
const EDGE_LINES = 40;

function maskLine(line: string): string {
  return line
    .replace(/url=[^)\s]*/gi, 'url=<url>')
    .replace(/https?:\/\/\S+/gi, '<url>')
    .replace(/[0-9a-f-]{36}\.local/gi, '<mdns>')
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>')
    .replace(/(^|[^0-9a-z])[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}/gi, '$1<ip>')
    .replace(/:\d{2,5}\b/g, ':<port>')
    .slice(0, 300);
}

/** Per file (one per Firefox process): counts and the first/last kept lines. */
function readFilteredLog(directory: string) {
  return readdirSync(directory).map((file) => {
    const lines = readFileSync(join(directory, file), 'utf-8').split('\n');
    const kept = [
      ...new Set(
        lines
          .filter((line) => INTERESTING.test(line) && !SECRET.test(line))
          .map(maskLine),
      ),
    ];
    const truncated = kept.length > EDGE_LINES * 2;
    return {
      file,
      totalLines: lines.length,
      uniqueKeptLines: kept.length,
      truncated,
      first: truncated ? kept.slice(0, EDGE_LINES) : kept,
      last: truncated ? kept.slice(-EDGE_LINES) : [],
    };
  });
}

type FlowResult = Awaited<ReturnType<typeof runFlow>>;

/** One round in its own Firefox, with MOZ_LOG; the raw log never stays. */
async function round(
  baseURL: string,
  prefs: Prefs,
  env: Record<string, string> = {},
) {
  const logDirectory = mkdtempSync(join(tmpdir(), 'ice-diag-'));
  let browser: Browser | undefined;
  let result: FlowResult | { outcome: 'error'; error: string };
  try {
    browser = await firefox.launch({
      firefoxUserPrefs: prefs,
      env: {
        ...(process.env as Record<string, string>),
        ...env,
        MOZ_LOG: LOG_MODULES,
        MOZ_LOG_FILE: join(logDirectory, 'moz.log'),
      },
    });
    result = await runFlow(browser, baseURL);
  } catch (error: unknown) {
    // A broken round is reported, and the next rounds still run.
    result = { outcome: 'error', error: String(error).split('\n')[0] ?? '' };
  }
  try {
    await browser?.close();
    return { ...result, log: readFilteredLog(logDirectory) };
  } finally {
    rmSync(logDirectory, { recursive: true, force: true });
  }
}

test('ICE diagnostic (temporary): Firefox candidates in the container', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(240_000);
  const url = baseURL ?? 'http://localhost:4300';
  const projectPrefs =
    (
      testInfo.project.use.launchOptions as {
        firefoxUserPrefs?: Prefs;
      }
    ).firefoxUserPrefs ?? {};

  const report = {
    interfaces: interfaceShapes(),
    A_projectPrefs: await runFlow(browser, url),
    L_projectPrefsWithLog: await round(url, projectPrefs),
    E_socketSandboxOff: await round(url, projectPrefs, {
      MOZ_DISABLE_SOCKET_PROCESS_SANDBOX: '1',
    }),
    F_noSocketProcess: await round(url, {
      ...projectPrefs,
      'network.process.enabled': false,
      'media.peerconnection.mtransport_process': false,
    }),
    // Only the WebRTC transport out of the socket process: isolates F.
    G_mtransportOnly: await round(url, {
      ...projectPrefs,
      'media.peerconnection.mtransport_process': false,
    }),
  };
  // Only proves the rounds ran: the diagnostic reports, it does not judge.
  expect(Object.keys(report)).toHaveLength(6);
  console.log(`ICE-DIAGNOSTIC ${JSON.stringify(report)}`);
  await testInfo.attach('ice-diagnostic.json', {
    body: JSON.stringify(report, null, 2),
    contentType: 'application/json',
  });
});
