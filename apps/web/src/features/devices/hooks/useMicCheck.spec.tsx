import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEVICE_PREFERENCE_KEY,
  type MediaDeviceSummary,
} from '@teleconsulta/media';
import {
  FakeAudioContext,
  FakeTrack,
  createFakeMediaEnv,
  createFakeScheduler,
  fakeStream,
  flush,
  tracksOf,
} from '@teleconsulta/media/testing';
import { MicCheckPanel } from '@/features/devices/components/MicCheckPanel';
import { useMicCheck, type UseMicCheckOptions } from './useMicCheck';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  };
}

const output = (deviceId: string, label: string): MediaDeviceSummary => ({
  kind: 'audiooutput',
  deviceId,
  label,
  groupId: '',
});

const OUTPUTS = [
  output('default', 'Padrão'),
  output('speakers', 'Alto-falantes'),
  output('headset', 'Headset'),
];

type HarnessProps = Omit<UseMicCheckOptions, 'meterOptions'> & {
  context: FakeAudioContext;
  scheduler: ReturnType<typeof createFakeScheduler>;
  gestureTarget: EventTarget;
};

function Harness({ context, scheduler, gestureTarget, ...rest }: HarnessProps) {
  const check = useMicCheck({
    ...rest,
    meterOptions: { createContext: () => context, scheduler, gestureTarget },
  });
  return (
    <MicCheckPanel check={check} muted={!rest.micOn} outputs={rest.outputs} />
  );
}

let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;
let sinkIds: string[];

beforeEach(() => {
  play = vi.fn(() => Promise.resolve());
  pause = vi.fn();
  sinkIds = [];
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: play,
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    value: pause,
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', {
    configurable: true,
    value: (id: string) => {
      sinkIds.push(id);
      return Promise.resolve();
    },
  });
});

function setup(props: Partial<HarnessProps> = {}) {
  const context = props.context ?? new FakeAudioContext('running');
  const scheduler = createFakeScheduler();
  const gestureTarget = new EventTarget();
  const fake = createFakeMediaEnv({ microphones: 2 });
  const mainTrack = new FakeTrack('audio', 'audioinput-0');
  const stream = fakeStream(mainTrack);
  const base: HarnessProps = {
    env: fake.env,
    audioStream: stream,
    micOn: true,
    outputs: OUTPUTS,
    outputSupported: true,
    storage: memoryStorage(),
    context,
    scheduler,
    gestureTarget,
    ...props,
  };
  const view = render(<Harness {...base} />);
  const rerender = (next: Partial<HarnessProps>) =>
    view.rerender(<Harness {...base} {...next} />);
  const audio = () =>
    view.container.querySelector('audio') as HTMLAudioElement & {
      srcObject: MediaStream | null;
    };
  return {
    ...view,
    base,
    context,
    scheduler,
    gestureTarget,
    stream,
    mainTrack,
    fake,
    rerender,
    audio,
  };
}

/** Turns the test on and grants its capture; returns the test track. */
async function startTest(fake: ReturnType<typeof createFakeMediaEnv>) {
  await userEvent.click(toggle());
  await settle();
  const pending = fake.pending()[0];
  const testStream = pending?.grant();
  await settle();
  return { testStream, testTrack: testStream && tracksOf(testStream)[0] };
}

const toggle = () => screen.getByRole('button', { name: 'Testar microfone' });

async function settle() {
  await act(async () => {
    await flush();
  });
}

describe('useMicCheck + MicCheckPanel', () => {
  describe('level meter', () => {
    it('updates aria-valuenow at most at 4 Hz and the bar every frame', () => {
      const { context, scheduler, container } = setup();
      context.analyser.samples = Array.from({ length: 2048 }, () => 1);

      act(() => scheduler.frame(16));
      const meter = screen.getByRole('meter', { name: 'Nível do microfone' });
      expect(meter.getAttribute('aria-valuenow')).toBe('10');
      expect(meter.getAttribute('aria-valuetext')).toBe('10 de 10');

      context.analyser.samples = [];
      act(() => scheduler.frame(16));
      const bar = container.querySelector<HTMLElement>('[style*="clip-path"]');
      expect(bar?.style.getPropertyValue('--mic-level')).toBe('0');
      // Within 250 ms: the accessible value has not changed yet.
      expect(meter.getAttribute('aria-valuenow')).toBe('10');

      act(() => scheduler.frame(250));
      expect(meter.getAttribute('aria-valuenow')).toBe('0');
    });

    it('muted: shows "Microfone mudo" instead of a meter and closes the context', () => {
      const { context, rerender } = setup();

      rerender({ micOn: false });

      expect(screen.getByText('Microfone mudo')).toBeTruthy();
      expect(screen.queryByRole('meter')).toBeNull();
      expect(context.closeCalls).toBe(1);
    });

    it('suspended context: shows the activate button until a gesture resumes it', async () => {
      const context = new FakeAudioContext('suspended');
      setup({ context });

      expect(screen.queryByRole('meter')).toBeNull();
      context.gestureAllowed = true;
      await userEvent.click(
        screen.getByRole('button', { name: 'Ativar medidor de áudio' }),
      );
      await settle();

      expect(
        screen.queryByRole('button', { name: 'Ativar medidor de áudio' }),
      ).toBeNull();
      expect(screen.getByRole('meter')).toBeTruthy();
    });

    it('closes the context on unmount', () => {
      const { context, unmount } = setup();

      unmount();

      expect(context.closeCalls).toBe(1);
    });
  });

  describe('microphone test (loopback)', () => {
    it('plays a separate capture without echo cancellation, with aria-pressed', async () => {
      const { audio, fake, mainTrack } = setup();

      const { testStream, testTrack } = await startTest(fake);

      expect(fake.calls[0]?.constraints.audio).toMatchObject({
        deviceId: { exact: 'audioinput-0' },
        echoCancellation: false,
      });
      expect(toggle().getAttribute('aria-pressed')).toBe('true');
      expect(play).toHaveBeenCalledOnce();
      expect(audio().srcObject).toBe(testStream);
      expect(screen.getByRole('status').textContent).toContain(
        'Teste de microfone ligado',
      );

      await userEvent.click(toggle());
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      expect(audio().srcObject).toBeNull();
      expect(testTrack?.stopCalls).toBe(1);
      expect(mainTrack.stopCalls).toBe(0);
    });

    it('muting stops it, and the disabled button explains why', async () => {
      const { rerender, audio, fake } = setup();
      const { testTrack } = await startTest(fake);

      rerender({ micOn: false });

      expect(testTrack?.stopCalls).toBe(1);
      expect(audio().srcObject).toBeNull();
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      expect((toggle() as HTMLButtonElement).disabled).toBe(true);
      const hint = document.getElementById(
        toggle().getAttribute('aria-describedby') ?? '',
      );
      expect(hint?.textContent).toBe('Ative o microfone para testar');

      rerender({ micOn: true });
      await settle();
      expect(fake.calls).toHaveLength(1); // no restart by surprise
    });

    it('a new microphone restarts it with a capture of the new one', async () => {
      const { rerender, fake } = setup();
      const { testTrack } = await startTest(fake);
      const next = fakeStream(new FakeTrack('audio', 'audioinput-1'));

      rerender({ audioStream: next });
      await settle();

      expect(testTrack?.stopCalls).toBe(1);
      expect(fake.calls[1]?.constraints.audio).toMatchObject({
        deviceId: { exact: 'audioinput-1' },
      });
    });

    it('stops the test capture on unmount', async () => {
      const { unmount, fake } = setup();
      const { testTrack } = await startTest(fake);

      unmount();

      expect(testTrack?.stopCalls).toBe(1);
    });

    it('unmount while the capture is pending: the late track is stopped', async () => {
      const { unmount, fake } = setup();
      await userEvent.click(toggle());
      await settle();

      unmount();
      const late = fake.pending()[0]?.grant();
      await settle();

      expect(late && tracksOf(late)[0]?.stopCalls).toBe(1);
    });

    it("the call's track ending turns the test off, without restarting it", async () => {
      const { fake, mainTrack } = setup();
      const { testTrack } = await startTest(fake);

      act(() => mainTrack.end());
      await settle();

      expect(testTrack?.stopCalls).toBe(1);
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      expect(screen.getByRole('status').textContent).toContain(
        'O teste de microfone parou',
      );
      expect(fake.calls).toHaveLength(1);
    });

    it('a capture that fails turns the test off with a message', async () => {
      const { fake } = setup();
      await userEvent.click(toggle());
      await settle();

      fake.pending()[0]?.deny('NotReadableError');
      await settle();

      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      expect(screen.getByRole('status').textContent).toContain(
        'Não foi possível abrir o microfone para o teste',
      );
    });

    it('blocked playback turns the test off with a message', async () => {
      play.mockImplementation(() => {
        const error = new Error('blocked');
        error.name = 'NotAllowedError';
        return Promise.reject(error);
      });
      const { fake } = setup();

      const { testTrack } = await startTest(fake);

      expect(testTrack?.stopCalls).toBe(1);
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      expect(screen.getByRole('status').textContent).toContain(
        'O navegador bloqueou o som',
      );
    });
  });

  describe('audio output', () => {
    const select = () =>
      screen.getByRole('combobox', { name: 'Saída de áudio' });

    it('is hidden where setSinkId is not supported', () => {
      setup({ outputSupported: false });

      expect(
        screen.queryByRole('combobox', { name: 'Saída de áudio' }),
      ).toBeNull();
    });

    it('switching saves id and label, keeping the other choices', async () => {
      const storage = memoryStorage({
        [DEVICE_PREFERENCE_KEY]: JSON.stringify({ audioInputId: 'mic-1' }),
      });
      setup({ storage });

      await userEvent.selectOptions(select(), 'headset');
      await settle();

      expect(sinkIds.at(-1)).toBe('headset');
      expect(JSON.parse(storage.data.get(DEVICE_PREFERENCE_KEY) ?? '')).toEqual(
        {
          audioInputId: 'mic-1',
          audioOutputId: 'headset',
          audioOutputLabel: 'Headset',
        },
      );
    });

    it('uses the remembered output, found by label if its id changed', async () => {
      const storage = memoryStorage({
        [DEVICE_PREFERENCE_KEY]: JSON.stringify({
          audioOutputId: 'old-id',
          audioOutputLabel: 'Headset',
        }),
      });
      setup({ storage });
      await settle();

      expect(sinkIds).toEqual(['headset']);
      expect((select() as HTMLSelectElement).value).toBe('headset');
    });

    it('a remembered output that is gone uses the default, without error', async () => {
      const storage = memoryStorage({
        [DEVICE_PREFERENCE_KEY]: JSON.stringify({
          audioOutputId: 'gone',
          audioOutputLabel: 'Gone',
        }),
      });
      setup({ storage });
      await settle();

      expect(sinkIds).toEqual(['']);
      expect((select() as HTMLSelectElement).value).toBe('default');
      expect(screen.getByRole('status').textContent).toBe('');
    });
  });
});
