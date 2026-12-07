import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { CameraPreview } from '@/features/devices/components/CameraPreview';
import { MediaErrorPanel } from '@/features/devices/components/MediaErrorPanel';
import { MediaToggles } from '@/features/devices/components/MediaToggles';
import { useLocalMedia } from '@/features/devices/hooks/useLocalMedia';

export function PreCallPage() {
  const media = useLocalMedia();
  const { state } = media;

  return (
    <section className="flex flex-col gap-6">
      <title>Pré-chamada · Teleconsulta</title>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Pré-chamada</h1>
        <p className="max-w-prose text-muted-foreground">
          Teste a câmera e o microfone antes da consulta.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-[3fr_2fr]">
        <CameraPreview
          stream={state.status === 'live' ? state.stream : null}
          cameraOn={media.cameraOn}
        />

        <div className="flex flex-col gap-4">
          <MediaToggles
            cameraOn={media.cameraOn}
            micOn={media.micOn}
            onToggleCamera={media.toggleCamera}
            onToggleMicrophone={media.toggleMicrophone}
          />
          <p role="status" className="text-muted-foreground">
            {state.status === 'requesting' &&
              'Pedindo acesso à câmera e ao microfone…'}
          </p>
          {state.status === 'error' && (
            <MediaErrorPanel error={state.error} onRetry={media.retry} />
          )}
        </div>
      </div>

      <Button asChild variant="outline" className="self-start">
        <Link to="/">Voltar para o início</Link>
      </Button>
    </section>
  );
}

export default PreCallPage;
