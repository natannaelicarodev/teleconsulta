import type { MediaError } from '@teleconsulta/media';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { CameraPreview } from '@/features/devices/components/CameraPreview';
import { DeviceSelect } from '@/features/devices/components/DeviceSelect';
import { MicCheckPanel } from '@/features/devices/components/MicCheckPanel';
import { MediaErrorList } from '@/features/devices/components/MediaErrorList';
import { MediaToggles } from '@/features/devices/components/MediaToggles';
import { useLocalMedia } from '@/features/devices/hooks/useLocalMedia';
import { useMicCheck } from '@/features/devices/hooks/useMicCheck';
import { describeMissingDevices } from '@/features/devices/media-error-messages';

/** A failed request for both devices sets the same error in both. */
function distinctErrors(errors: {
  camera: MediaError | null;
  microphone: MediaError | null;
}): MediaError[] {
  const list = [errors.camera, errors.microphone].filter(
    (error): error is MediaError => error !== null,
  );
  return [...new Set(list)];
}

function previewPlaceholder(
  missingCamera: boolean,
  cameraOn: boolean,
): string | null {
  if (missingCamera) return 'Nenhuma câmera encontrada';
  if (!cameraOn) return 'Câmera desligada';
  return null;
}

export function PreCallPage() {
  const media = useLocalMedia();
  const notice = describeMissingDevices(media.missing);
  const outputs = media.devices?.hasLabels ? media.devices.audioOutputs : null;
  const micCheck = useMicCheck({
    audioStream: media.audioStream,
    micOn: media.micOn,
    outputs,
  });

  return (
    <section className="flex flex-col gap-6">
      <title>Pré-chamada · Teleconsulta</title>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Pré-chamada</h1>
        <p className="max-w-prose text-muted-foreground">
          Teste a câmera e o microfone antes da consulta.
        </p>
      </div>

      {/* minmax(0, …): a long device name must not widen the page (reflow). */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <CameraPreview
          stream={media.videoStream}
          placeholder={previewPlaceholder(media.missing.camera, media.cameraOn)}
        />

        <div className="flex flex-col gap-4">
          <MediaToggles
            cameraOn={media.cameraOn && !media.missing.camera}
            micOn={media.micOn && !media.missing.microphone}
            cameraDisabled={media.missing.camera}
            micDisabled={media.missing.microphone}
            onToggleCamera={media.toggleCamera}
            onToggleMicrophone={media.toggleMicrophone}
          />
          {media.devices?.hasLabels && (
            <div className="flex flex-col gap-3">
              {media.devices.videoInputs.length > 0 && (
                <DeviceSelect
                  id="camera-device"
                  label="Câmera em uso"
                  fallbackName="Câmera"
                  devices={media.devices.videoInputs}
                  value={media.selected.camera}
                  disabled={!media.cameraOn}
                  onChange={(id) => media.selectDevice('camera', id)}
                />
              )}
              {media.devices.audioInputs.length > 0 && (
                <DeviceSelect
                  id="microphone-device"
                  label="Microfone em uso"
                  fallbackName="Microfone"
                  devices={media.devices.audioInputs}
                  value={media.selected.microphone}
                  onChange={(id) => media.selectDevice('microphone', id)}
                />
              )}
            </div>
          )}
          {media.audioStream && (
            <MicCheckPanel
              check={micCheck}
              muted={!media.micOn}
              outputs={outputs}
            />
          )}
          {/* Always rendered: a live region must exist before its text
              changes for screen readers to announce it. */}
          <div
            role="status"
            className="flex flex-col gap-1 text-muted-foreground"
          >
            {media.requesting && <p>Pedindo acesso aos dispositivos…</p>}
            {notice && <p>{notice}</p>}
          </div>
          <MediaErrorList
            errors={distinctErrors(media.errors)}
            onRetry={media.retry}
          />
        </div>
      </div>

      <Button asChild variant="outline" className="self-start">
        <Link to="/">Voltar para o início</Link>
      </Button>
    </section>
  );
}

export default PreCallPage;
