import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MediaToggles } from './MediaToggles';

describe('MediaToggles', () => {
  it('exposes on/off with aria-pressed and a fixed name', () => {
    render(
      <MediaToggles
        cameraOn
        micOn={false}
        onToggleCamera={vi.fn()}
        onToggleMicrophone={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Câmera', pressed: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Microfone', pressed: false }),
    ).toBeTruthy();
  });

  it('calls the toggle handlers, also from the keyboard', async () => {
    const onToggleCamera = vi.fn();
    const onToggleMicrophone = vi.fn();
    render(
      <MediaToggles
        cameraOn
        micOn
        onToggleCamera={onToggleCamera}
        onToggleMicrophone={onToggleMicrophone}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Câmera' }));
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');

    expect(onToggleCamera).toHaveBeenCalledOnce();
    expect(onToggleMicrophone).toHaveBeenCalledOnce();
  });
});
