import type { MediaError } from '@teleconsulta/media';
import { MediaErrorPanel } from './MediaErrorPanel';

interface MediaErrorListProps {
  errors: MediaError[];
  onRetry: () => void;
}

/**
 * The alert region is always rendered, even with no errors: a live region
 * must exist before its content changes for every screen reader to
 * announce it. An alert inserted together with its text is announced by
 * some screen readers and missed by others.
 */
export function MediaErrorList({ errors, onRetry }: MediaErrorListProps) {
  return (
    <div role="alert" className="flex flex-col gap-3">
      {errors.map((error, index) => (
        <MediaErrorPanel key={index} error={error} onRetry={onRetry} />
      ))}
    </div>
  );
}

export default MediaErrorList;
