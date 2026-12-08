import type { SignalingConnection } from '@teleconsulta/call-machine';

/** Visible text while Socket.IO reconnects by itself. */
export function ConnectionNotice({
  connection,
}: {
  connection: SignalingConnection | null;
}) {
  if (connection !== 'reconnecting') {
    return null;
  }
  return (
    <p className="font-medium text-muted-foreground">
      Conexão perdida, tentando reconectar…
    </p>
  );
}

export default ConnectionNotice;
