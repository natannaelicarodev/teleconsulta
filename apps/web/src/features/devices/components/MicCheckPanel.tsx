import type { LoopbackError, MediaDeviceSummary } from '@teleconsulta/media';
import { Headphones } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { MicCheck } from '@/features/devices/hooks/useMicCheck';
import { DeviceSelect } from './DeviceSelect';
import { MicLevelMeter } from './MicLevelMeter';

interface MicCheckPanelProps {
  check: MicCheck;
  muted: boolean;
  /** Output devices once labels are known; null before that. */
  outputs: MediaDeviceSummary[] | null;
}

function describeLoopbackError(error: LoopbackError): string {
  switch (error.kind) {
    case 'playback-blocked':
      return 'O navegador bloqueou o som. Clique em "Testar microfone" de novo.';
    case 'capture-failed':
      return 'Não foi possível abrir o microfone para o teste. Tente de novo.';
    case 'interrupted':
      return 'O teste de microfone parou porque o microfone foi interrompido.';
    case 'aborted':
    case 'unknown':
      return 'Não foi possível tocar o som do microfone. Tente de novo.';
  }
}

/** The output in use: the chosen one, else the system default entry. */
function outputValue(
  outputId: string | null,
  outputs: MediaDeviceSummary[],
): string | null {
  if (outputId !== null) return outputId;
  return outputs.some((d) => d.deviceId === 'default') ? 'default' : null;
}

/**
 * Level meter plus "Testar microfone": the user hears their own voice
 * live (loopback). Nothing is recorded.
 */
export function MicCheckPanel({ check, muted, outputs }: MicCheckPanelProps) {
  const showOutputs =
    check.outputSupported && outputs !== null && outputs.length > 0;

  return (
    <div className="flex flex-col gap-3">
      <MicLevelMeter
        steps={check.steps}
        visualRef={check.visualRef}
        muted={muted}
        suspended={check.suspended}
        onActivate={check.activateMeter}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant={check.testing ? 'secondary' : 'outline'}
          aria-pressed={check.testing}
          aria-describedby={muted ? 'mic-test-hint' : undefined}
          disabled={muted}
          onClick={check.toggleTest}
        >
          Testar microfone
        </Button>
        {muted && (
          <p id="mic-test-hint" className="text-sm text-muted-foreground">
            Ative o microfone para testar
          </p>
        )}
      </div>
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Headphones aria-hidden="true" className="size-4 shrink-0" />
        Use fone de ouvido para evitar microfonia
      </p>

      {showOutputs && (
        <DeviceSelect
          id="audio-output-device"
          label="Saída de áudio"
          fallbackName="Saída"
          emptyLabel="Padrão do sistema"
          devices={outputs}
          value={outputValue(check.outputId, outputs)}
          onChange={check.selectOutput}
        />
      )}

      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- live loopback of the user's own voice: nothing to caption; hidden, no controls */}
      <audio ref={check.audioRef} hidden data-testid="mic-loopback" />

      {/* Always rendered so screen readers announce changes. */}
      <div role="status" className="text-sm">
        {check.testing && (
          <p className="text-muted-foreground">
            Teste de microfone ligado: você está ouvindo o seu microfone.
          </p>
        )}
        {check.error && (
          <p className="text-destructive">
            {describeLoopbackError(check.error)}
          </p>
        )}
      </div>
    </div>
  );
}

export default MicCheckPanel;
