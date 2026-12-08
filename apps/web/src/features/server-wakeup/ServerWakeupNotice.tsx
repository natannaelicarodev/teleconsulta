import { Button } from '@/components/ui/button';
import type { ServerWakeup } from './useServerWakeup';

export const WAKE_FAILED_MESSAGE =
  'Não foi possível falar com o servidor. Confira a sua conexão e tente de novo.';

/**
 * Visible side of the wake-up: the "waking up" text after 2 s and, when
 * every retry failed, the "Tentar de novo" button. The failure text goes in
 * the page's alert region (WAKE_FAILED_MESSAGE) and the announcement in its
 * live region.
 */
export function ServerWakeupNotice({ wakeup }: { wakeup: ServerWakeup }) {
  if (wakeup.status === 'waking') {
    return (
      <p className="text-muted-foreground">
        Acordando o servidor, isso pode levar alguns segundos…
      </p>
    );
  }
  if (wakeup.status === 'failed') {
    return (
      <Button variant="outline" className="self-start" onClick={wakeup.retry}>
        Tentar de novo
      </Button>
    );
  }
  return null;
}

export default ServerWakeupNotice;
