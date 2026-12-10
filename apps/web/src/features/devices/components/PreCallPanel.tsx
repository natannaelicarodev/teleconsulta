import type { MediaError } from '@teleconsulta/media';
import { CameraPreview } from './CameraPreview';
import { DeviceSelect } from './DeviceSelect';
import { MicCheckPanel } from './MicCheckPanel';
import { MediaErrorList } from './MediaErrorList';
import { MediaToggles } from './MediaToggles';
import type { LocalMediaControls } from '../hooks/useLocalMedia';
import { useMicCheck } from '../hooks/useMicCheck';
import { describeMissingDevices } from '../media-error-messages';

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

/**
 * Camera preview, device toggles and selectors, microphone check and media
 * errors: the pre-call checks, shared by the pre-call page and both
 * waiting-room screens. The page owns the local media (useLocalMedia) and
 * passes it here, so the call uses the same tracks.
 */
export function PreCallPanel({ media }: { media: LocalMediaControls }) {
  const notice = describeMissingDevices(media.missing);
  const outputs = media.devices?.hasLabels ? media.devices.audioOutputs : null;
  const micCheck = useMicCheck({
    audioStream: media.audioStream,
    micOn: media.micOn,
    outputs,
  });

  // minmax(0, …): a long device name must not widen the page (reflow).
  return (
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
  );
}

export default PreCallPanel;
