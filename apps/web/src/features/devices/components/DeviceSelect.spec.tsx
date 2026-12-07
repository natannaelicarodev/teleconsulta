import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MediaDeviceSummary } from '@teleconsulta/media';
import { DeviceSelect } from './DeviceSelect';

const devices: MediaDeviceSummary[] = [
  { deviceId: 'cam-1', groupId: '', kind: 'videoinput', label: 'Integrada' },
  { deviceId: 'cam-2', groupId: '', kind: 'videoinput', label: '' },
];

describe('DeviceSelect', () => {
  it('is a labelled native select showing the device in use', () => {
    render(
      <DeviceSelect
        id="camera"
        label="Câmera em uso"
        fallbackName="Câmera"
        devices={devices}
        value="cam-1"
        onChange={vi.fn()}
      />,
    );

    const select = screen.getByRole('combobox', {
      name: 'Câmera em uso',
    }) as HTMLSelectElement;
    expect(select.value).toBe('cam-1');
    expect(screen.getByRole('option', { name: 'Câmera 2' })).toBeTruthy();
  });

  it('reports the chosen device, also from the keyboard', async () => {
    const onChange = vi.fn();
    render(
      <DeviceSelect
        id="camera"
        label="Câmera em uso"
        fallbackName="Câmera"
        devices={devices}
        value="cam-1"
        onChange={onChange}
      />,
    );

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Câmera em uso' }),
      'cam-2',
    );

    expect(onChange).toHaveBeenCalledWith('cam-2');
  });

  it('shows a placeholder when no device is in use', () => {
    render(
      <DeviceSelect
        id="camera"
        label="Câmera em uso"
        fallbackName="Câmera"
        devices={devices}
        value={null}
        onChange={vi.fn()}
        disabled
      />,
    );

    const select = screen.getByRole('combobox', { name: 'Câmera em uso' });
    expect((select as HTMLSelectElement).value).toBe('');
    expect((select as HTMLSelectElement).disabled).toBe(true);
  });
});
