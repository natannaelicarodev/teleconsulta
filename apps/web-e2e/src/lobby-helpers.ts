import {
  expect,
  type Browser,
  type Page,
  type Request,
} from '@playwright/test';

export const PATIENT_NAME = 'Maria Exemplo';

/** The polite live region of the page (visually hidden, always mounted). */
export const liveRegion = (page: Page) =>
  page.locator('[role="status"][aria-live="polite"]');

/** The doctor creates a consultation from home; returns the patient link. */
export async function createConsultation(doctor: Page): Promise<string> {
  await doctor.goto('/');
  await doctor.getByRole('button', { name: 'Entrar como médico' }).click();
  await expect(
    doctor.getByRole('heading', { level: 1, name: 'Consulta: médico' }),
  ).toBeVisible();
  await expect(
    doctor.getByText('Nenhum paciente na sala de espera ainda.'),
  ).toBeVisible();
  return doctor.getByRole('textbox', { name: 'Link da consulta' }).inputValue();
}

/** A second browser context: another person, with their own storage. */
export async function openPatient(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

/** The patient opens the link, types a name and enters the waiting room. */
export async function enterWaitingRoom(
  patient: Page,
  link: string,
  name = PATIENT_NAME,
): Promise<void> {
  await patient.goto(link);
  await patient.getByRole('textbox', { name: 'Seu nome' }).fill(name);
  await patient
    .getByRole('button', { name: 'Entrar na sala de espera' })
    .click();
  await expect(
    patient.getByText('Aguardando o médico admitir você'),
  ).toBeVisible();
}

interface TrackedWindow {
  __testWebSockets: WebSocket[];
}

const isSocketIo = (url: URL) => url.pathname.startsWith('/socket.io/');

/**
 * Lets the test cut the page's connection to the signaling server and give
 * it back. context.setOffline does not close a WebSocket that is already
 * open in Chromium and did not reliably keep Socket.IO from reconnecting, so:
 *
 * - every WebSocket the page opens is kept, to be closed from the page;
 * - while cut, new Socket.IO requests (polling and WebSocket) are refused.
 *
 * Call before the page connects.
 */
export async function controlSignalingNetwork(page: Page): Promise<{
  cut(): Promise<number>;
  restore(): void;
}> {
  let blocked = false;
  await page.addInitScript(() => {
    const Native = window.WebSocket;
    const opened: WebSocket[] = [];
    (window as unknown as TrackedWindow).__testWebSockets = opened;
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        opened.push(this);
      }
    };
  });
  await page.route(isSocketIo, (route) =>
    blocked ? route.abort('internetdisconnected') : route.continue(),
  );
  // Long-polling requests still waiting for the server. Socket.IO starts
  // with polling and upgrades to WebSocket; until the upgrade ends, a poll
  // is pending and keeps the connection alive after the WebSocket closes.
  const pendingPolls = new Set<Request>();
  const isPoll = (request: Request) => {
    const url = new URL(request.url());
    return isSocketIo(url) && url.searchParams.get('transport') === 'polling';
  };
  page.on('request', (request) => {
    if (isPoll(request)) pendingPolls.add(request);
  });
  page.on('requestfinished', (request) => pendingPolls.delete(request));
  page.on('requestfailed', (request) => pendingPolls.delete(request));
  await page.routeWebSocket(isSocketIo, (ws) => {
    if (blocked) {
      void ws.close();
    } else {
      ws.connectToServer();
    }
  });

  const openSockets = () =>
    page.evaluate(
      () =>
        (window as unknown as TrackedWindow).__testWebSockets.filter(
          (socket) => socket.readyState === WebSocket.OPEN,
        ).length,
    );

  return {
    /** Cuts the connection; returns how many open sockets were closed. */
    async cut() {
      // Wait for the upgrade: a WebSocket open and no poll pending, so
      // closing the WebSocket really cuts the connection.
      await expect
        .poll(async () => (await openSockets()) > 0 && pendingPolls.size === 0)
        .toBe(true);
      blocked = true;
      return page.evaluate(() => {
        const open = (
          window as unknown as TrackedWindow
        ).__testWebSockets.filter(
          (socket) => socket.readyState === WebSocket.OPEN,
        );
        for (const socket of open) {
          socket.close();
        }
        return open.length;
      });
    },
    restore() {
      blocked = false;
    },
  };
}
