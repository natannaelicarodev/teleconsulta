import { Button } from '@/components/ui/button';
import type { LobbySnapshot } from '../useLobby';

/** The doctor's view of the waiting room: who is there, admit or deny. */
export function DoctorLobbyPanel({
  snapshot,
  onAdmit,
  onDeny,
}: {
  snapshot: LobbySnapshot | null;
  onAdmit(): void;
  onDeny(): void;
}) {
  const context = snapshot?.context;
  const patient = context?.patient ?? null;
  const pending = context?.pendingDecision ?? null;

  let content;
  if (snapshot?.value === 'connecting') {
    content = (
      <>
        <p className="text-lg font-medium">Conectando…</p>
        {patient && (
          <p className="text-muted-foreground">{patient.name} foi admitido.</p>
        )}
      </>
    );
  } else if (!context?.joined) {
    content = <p className="text-muted-foreground">Entrando na consulta…</p>;
  } else if (patient?.status === 'waiting') {
    content = (
      <>
        <p>
          <strong>{patient.name}</strong> está na sala de espera.
        </p>
        <div className="flex flex-wrap gap-2">
          {/* aria-disabled keeps focus on the button while the decision
              travels to the server. */}
          <Button
            aria-disabled={pending !== null}
            className="aria-disabled:opacity-60"
            onClick={() => {
              if (pending === null) onAdmit();
            }}
          >
            Admitir
          </Button>
          <Button
            variant="outline"
            aria-disabled={pending !== null}
            className="aria-disabled:opacity-60"
            onClick={() => {
              if (pending === null) onDeny();
            }}
          >
            Recusar
          </Button>
        </div>
      </>
    );
  } else {
    content = (
      <p className="text-muted-foreground">
        Nenhum paciente na sala de espera ainda.
      </p>
    );
  }

  return (
    <section
      aria-labelledby="waiting-room-title"
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <h2 id="waiting-room-title" className="text-xl font-semibold">
        Sala de espera
      </h2>
      {content}
    </section>
  );
}

export default DoctorLobbyPanel;
