import { useQuery } from '@tanstack/react-query';
import {
  ConsultationIdSchema,
  DISPLAY_NAME_MAX_LENGTH,
  DisplayNameSchema,
} from '@teleconsulta/contracts';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useParams } from 'react-router';
import { AlertRegion } from '@/components/AlertRegion';
import { LiveRegion } from '@/components/LiveRegion';
import { Button } from '@/components/ui/button';
import { fetchConsultation } from '@/features/consultations/api';
import {
  loadParticipantToken,
  loadPatientName,
  saveParticipantToken,
  savePatientName,
} from '@/features/consultations/consultation-storage';
import { useSignalingConfig } from '@/features/consultations/SignalingConfigProvider';
import { PreCallPanel } from '@/features/devices/components/PreCallPanel';
import { useLocalMedia } from '@/features/devices/hooks/useLocalMedia';
import { callStatusText } from '@/features/lobby/call-status';
import { ConnectionNotice } from '@/features/lobby/components/ConnectionNotice';
import { ConsultationUnavailable } from '@/features/lobby/components/ConsultationUnavailable';
import { DeniedView } from '@/features/lobby/components/DeniedView';
import {
  describePatientChange,
  viewKey,
  type PatientView,
} from '@/features/lobby/lobby-announcements';
import { describeLobbyError } from '@/features/lobby/lobby-error-messages';
import { useAnnouncement } from '@/features/lobby/useAnnouncement';
import { useLobby, type LobbyOptions } from '@/features/lobby/useLobby';
import {
  ServerWakeupNotice,
  WAKE_FAILED_MESSAGE,
} from '@/features/server-wakeup/ServerWakeupNotice';
import { useServerWakeup } from '@/features/server-wakeup/useServerWakeup';
import { useRescueFocus } from '@/hooks/useRescueFocus';

const DISCONNECTED_MESSAGE =
  'A conexão com a sala de espera foi encerrada: você abriu esta consulta em outra aba.';

const NAME_HINT =
  'Use um nome fictício: este é um projeto de demonstração e não guarda dados.';

const NAME_ERROR = `Digite um nome com até ${DISPLAY_NAME_MAX_LENGTH} caracteres.`;

export function ConsultationPage() {
  const params = useParams();
  const id = ConsultationIdSchema.safeParse(params['consultationId']);
  if (!id.success) {
    return <NotFound />;
  }
  return <PatientConsultation key={id.data} consultationId={id.data} />;
}

function NotFound() {
  return (
    <ConsultationUnavailable
      title="Consulta não encontrada ou expirada"
      description="Confira o link com o médico. Uma consulta sem ninguém conectado expira depois de um tempo."
    />
  );
}

function PatientConsultation({ consultationId }: { consultationId: string }) {
  const { baseUrl } = useSignalingConfig();
  const wakeup = useServerWakeup();
  const ready = wakeup.status === 'ready';
  const consultation = useQuery({
    queryKey: ['consultation', baseUrl, consultationId],
    queryFn: ({ signal }) => fetchConsultation(baseUrl, consultationId, signal),
    enabled: ready,
    retry: 2,
    // Asked once: the waiting room then lives on the socket. A refetch that
    // failed on focus or reconnect would put an error over a working room.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // A failed refetch keeps the data: only a first answer that never came is
  // an error.
  const consultationFailed =
    consultation.isError && consultation.data === undefined;
  const exists = consultation.data != null;

  // The page owns the camera and microphone: the pre-call shows them and
  // the call sends them. Off once there is nothing more to show.
  const [finished, setFinished] = useState(false);
  const media = useLocalMedia({
    enabled: consultation.data !== null && !finished,
  });
  const { localMedia } = media;

  // The token from an earlier visit in this tab keeps the seat (ADR 0009).
  const [savedToken] = useState(() => loadParticipantToken(consultationId));
  const options = useMemo<LobbyOptions | null>(
    () =>
      exists
        ? {
            role: 'patient',
            consultationId,
            localMedia,
            ...(savedToken === null ? {} : { participantToken: savedToken }),
          }
        : null,
    [exists, consultationId, savedToken, localMedia],
  );
  const { snapshot, send } = useLobby(options);
  const context = snapshot?.context;
  const state = snapshot?.value ?? null;
  // Adjusted during render: the camera light goes out with "Chamada
  // encerrada", not one effect later.
  const nowFinished =
    state === 'ended' || state === 'denied' || context?.error === 'not-found';
  if (nowFinished && !finished) {
    setFinished(true);
  }
  const callStatus = callStatusText(state);
  // Kept here, not in the form: the form unmounts while in the waiting
  // room and must show the name again after a refused join.
  const [name, setName] = useState(() => loadPatientName(consultationId) ?? '');

  const token = context?.participantToken ?? null;
  const joinedName = context?.joined ? context.displayName : null;
  useEffect(() => {
    if (token !== null) {
      saveParticipantToken(consultationId, token);
    }
  }, [consultationId, token]);
  useEffect(() => {
    if (joinedName !== null) {
      savePatientName(consultationId, joinedName);
    }
  }, [consultationId, joinedName]);

  const announcement = useAnnouncement<PatientView>(
    {
      wake: wakeup.status,
      state: state ?? 'none',
      connection: context?.signalingConnection ?? 'idle',
      joined: context?.joined ?? false,
    },
    viewKey,
    describePatientChange,
  );

  // The live region stays the same element whatever the screen shows: a
  // region mounted together with its text is not announced.
  const live = <LiveRegion message={announcement} />;
  if (consultation.data === null || context?.error === 'not-found') {
    return (
      <>
        {live}
        <NotFound />
      </>
    );
  }
  if (state === 'denied') {
    return (
      <>
        {live}
        <DeniedView />
      </>
    );
  }

  const error =
    wakeup.status === 'failed' || consultationFailed
      ? WAKE_FAILED_MESSAGE
      : context?.signalingConnection === 'disconnected'
        ? DISCONNECTED_MESSAGE
        : context?.error
          ? describeLobbyError(context.error, 'patient')
          : null;

  return (
    <>
      {live}
      <section className="flex flex-col gap-8">
        <title>Consulta · Teleconsulta</title>
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Consulta</h1>
          <p className="max-w-prose text-muted-foreground">
            Teste a câmera e o microfone e entre na sala de espera. O médico
            admite você quando a consulta começar.
          </p>
        </div>
        <ServerWakeupNotice wakeup={wakeup} />
        {consultationFailed && (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => void consultation.refetch()}
          >
            Tentar de novo
          </Button>
        )}
        <ConnectionNotice connection={context?.signalingConnection ?? null} />
        <AlertRegion message={error} />

        {state === 'preCall' && (
          <JoinForm
            name={name}
            onNameChange={setName}
            retryLabel={context?.error === 'room-full'}
            refused={context?.error != null}
            onJoin={(displayName) => send({ type: 'JOIN', displayName })}
          />
        )}
        {state === 'lobby' && (
          <StatusPanel title="Sala de espera">
            <p className="text-lg">
              {context?.joined
                ? 'Aguardando o médico admitir você'
                : 'Entrando na sala de espera…'}
            </p>
          </StatusPanel>
        )}
        {callStatus !== null && (
          <StatusPanel title="Consulta">
            <p className="text-lg font-medium">{callStatus}</p>
          </StatusPanel>
        )}

        {!finished && (
          <section
            aria-labelledby="devices-title"
            className="flex flex-col gap-4"
          >
            <h2 id="devices-title" className="text-xl font-semibold">
              Câmera e microfone
            </h2>
            <PreCallPanel media={media} />
          </section>
        )}
      </section>
    </>
  );
}

/**
 * Replaces the form (waiting) or the waiting room (connecting). Focus moves
 * to its title when the control that had it left the screen.
 */
function StatusPanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useRescueFocus(heading);
  return (
    <section className="flex flex-col gap-2 rounded-lg border p-4">
      <h2
        ref={heading}
        tabIndex={-1}
        className="text-xl font-semibold focus:outline-none"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function JoinForm({
  name,
  onNameChange,
  retryLabel,
  refused,
  onJoin,
}: {
  name: string;
  onNameChange(name: string): void;
  retryLabel: boolean;
  /** The form is back after a refused join: focus goes to its button. */
  refused: boolean;
  onJoin(displayName: string): void;
}) {
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  useRescueFocus(submitButton, { enabled: refused });
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = DisplayNameSchema.safeParse(name);
    if (!parsed.success) {
      setInvalid(true);
      // The field's description now includes the error, read on focus.
      input.current?.focus();
      return;
    }
    setInvalid(false);
    onJoin(parsed.data);
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex max-w-md flex-col gap-3"
      aria-label="Entrar na sala de espera"
    >
      <label htmlFor={inputId} className="font-medium">
        Seu nome
      </label>
      <input
        ref={input}
        id={inputId}
        value={name}
        onChange={(event) => onNameChange(event.target.value)}
        maxLength={DISPLAY_NAME_MAX_LENGTH}
        autoComplete="off"
        aria-invalid={invalid}
        aria-describedby={invalid ? `${hintId} ${errorId}` : hintId}
        className="w-full min-w-0 rounded-md border px-3 py-2"
      />
      <p id={hintId} className="text-sm text-muted-foreground">
        {NAME_HINT}
      </p>
      {invalid && (
        <p id={errorId} className="text-sm text-destructive">
          {NAME_ERROR}
        </p>
      )}
      <Button ref={submitButton} type="submit" className="self-start">
        {retryLabel ? 'Tentar de novo' : 'Entrar na sala de espera'}
      </Button>
    </form>
  );
}

export default ConsultationPage;
