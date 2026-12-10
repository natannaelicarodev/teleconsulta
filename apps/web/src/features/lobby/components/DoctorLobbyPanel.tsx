import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useRescueFocus } from '@/hooks/useRescueFocus';
import { callStatusText } from '../call-status';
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
  const title = useRef<HTMLHeadingElement>(null);

  const callStatus = callStatusText(snapshot?.value);
  let kind: 'call' | 'joining' | 'waiting' | 'empty';
  if (callStatus !== null) {
    kind = 'call';
  } else if (!context?.joined) {
    kind = 'joining';
  } else if (patient?.status === 'waiting') {
    kind = 'waiting';
  } else {
    kind = 'empty';
  }
  // "Admitir" and "Recusar" leave the screen once the server answers (or
  // the patient leaves): focus goes to the panel's title, not to <body>.
  // Counted during render, so other changes (joining, then empty) never
  // move focus.
  const [lastKind, setLastKind] = useState(kind);
  const [buttonsLeft, setButtonsLeft] = useState(0);
  if (kind !== lastKind) {
    setLastKind(kind);
    if (lastKind === 'waiting') {
      setButtonsLeft((count) => count + 1);
    }
  }
  useRescueFocus(title, { trigger: buttonsLeft, onMount: false });

  let content;
  if (kind === 'call') {
    content = (
      <>
        <p className="text-lg font-medium">{callStatus}</p>
        {patient && (
          <p className="text-muted-foreground">{patient.name} foi admitido.</p>
        )}
      </>
    );
  } else if (kind === 'joining') {
    content = <p className="text-muted-foreground">Entrando na consulta…</p>;
  } else if (kind === 'waiting' && patient) {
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
      <h2
        ref={title}
        id="waiting-room-title"
        tabIndex={-1}
        className="text-xl font-semibold focus:outline-none"
      >
        Sala de espera
      </h2>
      {content}
    </section>
  );
}

export default DoctorLobbyPanel;
