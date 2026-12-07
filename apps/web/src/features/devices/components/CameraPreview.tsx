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
 *
 * The <video> element is never unmounted while the screen exists: off,
 * loading and recovering are `srcObject = null` plus an overlay.
 * Remounting it (or assigning a new srcObject) restarts playback, which
 * the user sees as a flash.
 */
export function CameraPreview({ stream, placeholder }: CameraPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hasVideo = (stream?.getVideoTracks().length ?? 0) > 0;
  const source = hasVideo ? stream : null;

  useEffect(() => {
    const video = videoRef.current;
    // Assign only on a real change of reference.
    if (video && video.srcObject !== source) video.srcObject = source;
  }, [source]);

  useEffect(() => {
    const video = videoRef.current;
    return () => {
      if (video) video.srcObject = null;
    };
  }, []);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-neutral-900">
      <video
        ref={videoRef}
        aria-label="Prévia da sua câmera"
        className="h-full w-full -scale-x-100 object-cover"
        hidden={!hasVideo}
        autoPlay
        playsInline
        muted
      />
      {!hasVideo && placeholder !== null && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-neutral-100">
          <VideoOff aria-hidden="true" className="size-8" />
          <p>{placeholder}</p>
        </div>
      )}
    </div>
  );
}

export default CameraPreview;
