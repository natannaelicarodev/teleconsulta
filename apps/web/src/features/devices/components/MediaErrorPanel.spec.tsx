import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MediaErrorPanel } from './MediaErrorPanel';

describe('MediaErrorPanel', () => {
  it('announces permission denied with help and retry', async () => {
    const onRetry = vi.fn();
    render(
      <MediaErrorPanel
        error={{ kind: 'permission-denied', target: 'camera-and-microphone' }}
        onRetry={onRetry}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(
      'Acesso à câmera e ao microfone bloqueado',
    );
    expect(
      screen.getByText('Como liberar a câmera e o microfone'),
    ).toBeTruthy();

    await userEvent.click(
      screen.getByRole('button', { name: 'Tentar de novo' }),
    );
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('names the device with the right gender', () => {
    render(
      <MediaErrorPanel
        error={{ kind: 'device-in-use', target: 'microphone' }}
        onRetry={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'O microfone está em uso' }),
    ).toBeTruthy();
    expect(
      screen.queryByText('Como liberar a câmera e o microfone'),
    ).toBeNull();
  });

  it.each(['insecure-context', 'unsupported'] as const)(
    'offers no retry for %s',
    (kind) => {
      render(<MediaErrorPanel error={{ kind }} onRetry={vi.fn()} />);

      expect(screen.getByRole('alert')).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: 'Tentar de novo' }),
      ).toBeNull();
    },
  );

  it('shows the error name for an unknown error', () => {
    render(
      <MediaErrorPanel
        error={{ kind: 'unknown', name: 'AbortError', message: '' }}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert').textContent).toContain('AbortError');
  });
});
