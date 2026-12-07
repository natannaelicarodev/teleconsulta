import type { RefObject } from 'react';
import { MicOff } from 'lucide-react';
import { METER_STEPS } from '@teleconsulta/media';
import { Button } from '@/components/ui/button';

interface MicLevelMeterProps {
  /** 0..10, at most 4 updates per second (screen readers). */
  steps: number;
  /** Receives --mic-level (0..1) every frame, outside React. */
  visualRef: RefObject<HTMLDivElement | null>;
  muted: boolean;
  /** Audio suspended by the browser until a user gesture. */
  suspended: boolean;
  onActivate: () => void;
}

const SEGMENTS = Array.from({ length: METER_STEPS }, (_, i) => i);

function Segments({ className }: { className: string }) {
  return (
    <div className="flex h-full gap-1">
      {SEGMENTS.map((i) => (
        <span key={i} className={`h-full flex-1 rounded-sm ${className}`} />
      ))}
    </div>
  );
}

/**
 * Microphone level in 10 steps. The lit part is a copy of the segments
 * clipped by --mic-level, which the meter sets every animation frame,
 * so the bar moves smoothly without re-rendering React.
 */
export function MicLevelMeter({
  steps,
  visualRef,
  muted,
  suspended,
  onActivate,
}: MicLevelMeterProps) {
  if (muted) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <MicOff aria-hidden="true" className="size-4" />
        Microfone mudo
      </p>
    );
  }

  if (suspended) {
    return (
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={onActivate}
      >
        Ativar medidor de áudio
      </Button>
    );
  }

  return (
    <div
      role="meter"
      aria-label="Nível do microfone"
      aria-valuemin={0}
      aria-valuemax={METER_STEPS}
      aria-valuenow={steps}
      aria-valuetext={`${steps} de ${METER_STEPS}`}
      className="relative h-3"
    >
      <Segments className="bg-muted" />
      <div
        ref={visualRef}
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          clipPath: 'inset(0 calc((1 - var(--mic-level, 0)) * 100%) 0 0)',
        }}
      >
        <Segments className="bg-emerald-600" />
      </div>
    </div>
  );
}

export default MicLevelMeter;
