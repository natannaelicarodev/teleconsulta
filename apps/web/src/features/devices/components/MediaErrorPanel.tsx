import type { MediaError } from '@teleconsulta/media';
import { Button } from '@/components/ui/button';
import { describeMediaError } from '../media-error-messages';
import { PermissionHelp } from './PermissionHelp';

interface MediaErrorPanelProps {
  error: MediaError;
  onRetry: () => void;
}

export function MediaErrorPanel({ error, onRetry }: MediaErrorPanelProps) {
  const message = describeMediaError(error);

  return (
    // No role of its own: it is rendered inside MediaErrorList's alert
    // region, which already announces it.
    <div className="flex flex-col gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
      <h2 className="font-semibold text-destructive">{message.title}</h2>
      <p>{message.description}</p>
      {message.showPermissionHelp && <PermissionHelp />}
      {message.canRetry && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={onRetry}
        >
          Tentar de novo
        </Button>
      )}
    </div>
  );
}

export default MediaErrorPanel;
