import type { MediaDeviceSummary } from '@teleconsulta/media';

interface DeviceSelectProps {
  id: string;
  label: string;
  devices: MediaDeviceSummary[];
  /** deviceId in use; null when the device is off or not started. */
  value: string | null;
  onChange: (deviceId: string) => void;
  /** Name for devices without a label, e.g. "Câmera" becomes "Câmera 2". */
  fallbackName: string;
  disabled?: boolean;
  /** Text of the placeholder shown while value is null. */
  emptyLabel?: string;
}

/**
 * Native <select> (decision 4): keyboard, screen readers and mobile
 * pickers work without extra code.
 */
export function DeviceSelect({
  id,
  label,
  devices,
  value,
  onChange,
  fallbackName,
  disabled = false,
  emptyLabel = 'Nenhum em uso',
}: DeviceSelectProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
      >
        {value === null && (
          <option value="" disabled>
            {emptyLabel}
          </option>
        )}
        {devices.map((device, index) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label || `${fallbackName} ${index + 1}`}
          </option>
        ))}
      </select>
    </div>
  );
}

export default DeviceSelect;
