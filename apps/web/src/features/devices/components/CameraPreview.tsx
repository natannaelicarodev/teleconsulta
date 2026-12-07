import { useEffect, useRef } from 'react';
import { VideoOff } from 'lucide-react';

interface CameraPreviewProps {
  stream: MediaStream | null;
  /** Shown when there is no video, e.g. "Câmera desligada". */
  placeholder: string | null;
}

/**
 * Self-view of the local camera, mirrored like a mirror (only here: the
 * other person will see the unmirrored image). Muted so the user does not
 * hear their own microphone.
 */
export function CameraPreview({ stream, placeholder }: CameraPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hasVideo = (stream?.getVideoTracks().length ?? 0) > 0;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = hasVideo ? stream : null;
    return () => {
      video.srcObject = null;
    };
  }, [stream, hasVideo]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-neutral-900">
      {hasVideo ? (
        <video
          ref={videoRef}
          aria-label="Prévia da sua câmera"
          className="h-full w-full -scale-x-100 object-cover"
          autoPlay
          playsInline
          muted
        />
      ) : placeholder === null ? null : (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-neutral-100">
          <VideoOff aria-hidden="true" className="size-8" />
          <p>{placeholder}</p>
        </div>
      )}
    </div>
  );
}

export default CameraPreview;
