import { Mic, MicOff, Video, VideoOff } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Off is solid red with white text. The tinted destructive variant falls
 * below 4.5:1 on hover.
 */
const OFF_CLASSES = 'bg-destructive text-white hover:bg-destructive/90';

interface MediaTogglesProps {
  cameraOn: boolean;
  micOn: boolean;
  onToggleCamera: () => void;
  onToggleMicrophone: () => void;
}

/**
 * Toggle buttons: the name stays fixed ("Câmera") and aria-pressed carries
 * on/off, so a screen reader says "Câmera, botão de alternância, pressionado".
 */
export function MediaToggles({
  cameraOn,
  micOn,
  onToggleCamera,
  onToggleMicrophone,
}: MediaTogglesProps) {
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        type="button"
        size="lg"
        variant={cameraOn ? 'secondary' : 'destructive'}
        className={cameraOn ? undefined : OFF_CLASSES}
        aria-pressed={cameraOn}
        onClick={onToggleCamera}
      >
        {cameraOn ? (
          <Video aria-hidden="true" />
        ) : (
          <VideoOff aria-hidden="true" />
        )}
        Câmera
      </Button>
      <Button
        type="button"
        size="lg"
        variant={micOn ? 'secondary' : 'destructive'}
        className={micOn ? undefined : OFF_CLASSES}
        aria-pressed={micOn}
        onClick={onToggleMicrophone}
      >
        {micOn ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
        Microfone
      </Button>
    </div>
  );
}

export default MediaToggles;
