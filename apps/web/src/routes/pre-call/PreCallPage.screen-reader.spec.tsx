import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { virtual } from '@guidepup/virtual-screen-reader';
import {
  FakeAudioContext,
  createFakeMediaEnv,
  createFakeScheduler,
  flush,
  type FakeMediaEnvOptions,
} from '@teleconsulta/media/testing';
import { MediaEnvironmentProvider } from '@/features/devices/MediaEnvironmentProvider';
import { PreCallPage } from './PreCallPage';

/*
 * Section D of docs/testes-manuais/etapa-1.md, with a virtual screen
 * reader (@guidepup/virtual-screen-reader): it walks the accessibility
 * tree in jsdom and logs what a screen reader would say, including
 * aria-live announcements ("polite: …"). The phrases follow its own
 * format, not NVDA's; the real NVDA run is .github/workflows/screen-reader.yml.
 */

async function settle(): Promise<void> {
  await act(async () => {
    await flush();
    await flush();
  });
}

async function renderPage(options: FakeMediaEnvOptions = {}) {
  for (const name of ['play', 'pause', 'setSinkId'] as const) {
    Object.defineProperty(HTMLMediaElement.prototype, name, {
      configurable: true,
      value: () => Promise.resolve(),
    });
  }
  const fake = createFakeMediaEnv({
    cameras: 2,
    microphones: 2,
    outputs: 2,
    ...options,
  });
  const context = new FakeAudioContext('running');
  const scheduler = createFakeScheduler();
  render(
    <MemoryRouter>
      <MediaEnvironmentProvider
        value={{
          media: fake.env,
          meterOptions: {
            createContext: () => context,
            scheduler,
            gestureTarget: new EventTarget(),
          },
          outputSupported: true,
          storage: { getItem: () => null, setItem: () => undefined },
        }}
      >
        <PreCallPage />
      </MediaEnvironmentProvider>
    </MemoryRouter>,
  );
  await virtual.start({ container: document.body });
  await settle();
  return { fake, context, scheduler };
}

/** Renders the page with both devices granted and the meter running. */
async function renderLive() {
  const page = await renderPage();
  await act(async () => {
    page.fake.calls[0]?.grant();
    await flush();
  });
  await settle();
  page.context.analyser.samples = Array.from({ length: 2048 }, () => 0.03);
  act(() => page.scheduler.frame(16));
  return page;
}

const log = () => virtual.spokenPhraseLog();

/** Moves the virtual cursor until it says something matching `pattern`. */
async function moveTo(pattern: RegExp, limit = 60): Promise<string> {
  for (let i = 0; i < limit; i += 1) {
    await virtual.next();
    const phrase = await virtual.lastSpokenPhrase();
    if (pattern.test(phrase)) return phrase;
  }
  throw new Error(`Never reached ${pattern}`);
}

/** Activates the item under the cursor, as Enter or Space would. */
async function activate(): Promise<void> {
  await act(async () => {
    await virtual.act();
    await flush();
  });
}

afterEach(async () => {
  await virtual.stop();
});

describe('PreCallPage with a virtual screen reader (section D)', () => {
  it('D1/D2: toggles keep a fixed name and announce pressed / not pressed', async () => {
    await renderLive();

    expect(await moveTo(/button, Câmera/)).toBe('button, Câmera, pressed');
    await activate();
    await virtual.previous();
    await virtual.next();
    expect(await virtual.lastSpokenPhrase()).toBe(
      'button, Câmera, not pressed',
    );

    expect(await moveTo(/button, Microfone/)).toBe(
      'button, Microfone, pressed',
    );
    await activate();
    await virtual.previous();
    await virtual.next();
    expect(await virtual.lastSpokenPhrase()).toBe(
      'button, Microfone, not pressed',
    );
  });

  it('D3: every device selector has its label', async () => {
    await renderLive();

    expect(await moveTo(/combobox, Câmera em uso/)).toMatch(
      /^combobox, Câmera em uso,/,
    );
    expect(await moveTo(/combobox, Microfone em uso/)).toMatch(
      /^combobox, Microfone em uso,/,
    );
    expect(await moveTo(/combobox, Saída de áudio/)).toMatch(
      /^combobox, Saída de áudio,/,
    );
  });

  it('D4: the meter says its name and value, and is never announced by itself', async () => {
    const { context, scheduler } = await renderLive();

    expect(await moveTo(/meter/)).toBe(
      'meter, Nível do microfone, min value 0, max value 10, current value 5 de 10',
    );
    const before = (await log()).length;

    // Two seconds of a changing level: 8 updates of aria-valuenow.
    for (let i = 0; i < 120; i += 1) {
      context.analyser.samples = Array.from({ length: 2048 }, () =>
        i % 2 === 0 ? 0.5 : 0.001,
      );
      act(() => scheduler.frame(16));
    }
    await settle();

    expect((await log()).slice(before)).toEqual([]);
  });

  it('D5: turning the microphone test on is announced', async () => {
    const { fake } = await renderLive();

    await moveTo(/button, Testar microfone/);
    await activate();
    await act(async () => {
      fake.pending()[0]?.grant();
      await flush();
    });
    await settle();

    expect(await log()).toContain(
      'polite: Teste de microfone ligado: você está ouvindo o seu microfone.',
    );
  });

  it('D6: muted, the test button is unavailable and says why', async () => {
    await renderLive();

    await moveTo(/button, Microfone/);
    await activate();
    const phrase = await moveTo(/button, Testar microfone/);

    expect(phrase).toContain('disabled');
    expect(phrase).toContain('Ative o microfone para testar');
  });

  describe('D7: errors and notices are announced without moving focus', () => {
    it('permission denied', async () => {
      const { fake } = await renderPage();

      await act(async () => {
        fake.calls[0]?.deny('NotAllowedError');
        await flush();
      });
      await settle();

      expect((await log()).join('\n')).toMatch(
        /(assertive|polite): .*Acesso à câmera e ao microfone bloqueado/,
      );
    });

    it('device in use', async () => {
      const { fake } = await renderPage();

      await act(async () => {
        fake.calls[0]?.deny('NotReadableError');
        await flush();
      });
      await settle();

      expect((await log()).join('\n')).toMatch(
        /(assertive|polite): .*A câmera ou o microfone está em uso/,
      );
    });

    it('no camera', async () => {
      const { fake } = await renderPage({ cameras: 0 });

      await act(async () => {
        fake.calls[0]?.grant();
        await flush();
      });
      await settle();

      expect(await log()).toContain(
        'polite: Nenhuma câmera encontrada — você pode seguir só com o microfone.',
      );
    });
  });

  it('D8: "Pedindo acesso aos dispositivos…" is announced once', async () => {
    await renderLive();

    const announced = (await log()).filter(
      (phrase) => phrase === 'polite: Pedindo acesso aos dispositivos…',
    );
    expect(announced).toHaveLength(1);
  });
});
