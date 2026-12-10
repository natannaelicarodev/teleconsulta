import { ConsultationIdSchema } from '@teleconsulta/contracts';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { AlertRegion } from '@/components/AlertRegion';
import { LiveRegion } from '@/components/LiveRegion';
import { PreCallPanel } from '@/features/devices/components/PreCallPanel';
import { useLocalMedia } from '@/features/devices/hooks/useLocalMedia';
import { loadDoctorKey } from '@/features/consultations/consultation-storage';
import { ConnectionNotice } from '@/features/lobby/components/ConnectionNotice';
import { ConsultationUnavailable } from '@/features/lobby/components/ConsultationUnavailable';
import { DoctorLobbyPanel } from '@/features/lobby/components/DoctorLobbyPanel';
import { PatientLinkPanel } from '@/features/lobby/components/PatientLinkPanel';
import {
  describeDoctorChange,
  viewKey,
  type DoctorView,
} from '@/features/lobby/lobby-announcements';
import { describeLobbyError } from '@/features/lobby/lobby-error-messages';
import { useAnnouncement } from '@/features/lobby/useAnnouncement';
import { useLobby, type LobbyOptions } from '@/features/lobby/useLobby';
import {
  ServerWakeupNotice,
  WAKE_FAILED_MESSAGE,
} from '@/features/server-wakeup/ServerWakeupNotice';
import { useServerWakeup } from '@/features/server-wakeup/useServerWakeup';

/** Name the doctor joins with: the patient never sees it in this stage. */
const DOCTOR_DISPLAY_NAME = 'Médico';

const DISCONNECTED_MESSAGE =
  'A conexão com a sala de espera foi encerrada: esta consulta foi aberta em outra aba.';

export function DoctorPage() {
  const params = useParams();
  const id = ConsultationIdSchema.safeParse(params['consultationId']);
  if (!id.success) {
    return <NotFound />;
  }
  return <DoctorConsultation key={id.data} consultationId={id.data} />;
}

function NotFound() {
  return (
    <ConsultationUnavailable
      title="Consulta não encontrada ou expirada"
      description="Confira o endereço ou crie uma nova consulta."
    />
  );
}

function DoctorConsultation({ consultationId }: { consultationId: string }) {
  const [doctorKey] = useState(() => loadDoctorKey(consultationId));
  const wakeup = useServerWakeup({ enabled: doctorKey !== null });
  const ready = wakeup.status === 'ready';
  // The page owns the camera and microphone: the pre-call shows them and
  // the call sends them. Off once there is nothing more to show.
  const [finished, setFinished] = useState(false);
  const media = useLocalMedia({ enabled: doctorKey !== null && !finished });
  const { localMedia } = media;
  const options = useMemo<LobbyOptions | null>(
    () =>
      ready && doctorKey !== null
        ? {
            role: 'doctor',
            consultationId,
            displayName: DOCTOR_DISPLAY_NAME,
            doctorKey,
            localMedia,
          }
        : null,
    [ready, doctorKey, consultationId, localMedia],
  );
  const { snapshot, send } = useLobby(options);
  const context = snapshot?.context;
  // Adjusted during render: the camera light goes out with "Chamada
  // encerrada", not one effect later.
  const nowFinished =
    snapshot?.value === 'ended' || context?.error === 'not-found';
  if (nowFinished && !finished) {
    setFinished(true);
  }

  const view: DoctorView = {
    wake: wakeup.status,
    state: String(snapshot?.value ?? 'none'),
    connection: context?.signalingConnection ?? 'idle',
    patientStatus: context?.patient?.status ?? 'none',
    patientName: context?.patient?.name ?? '',
    pendingDecision: context?.pendingDecision ?? null,
  };
  const announcement = useAnnouncement(view, viewKey, describeDoctorChange);

  const live = <LiveRegion message={announcement} />;
  if (doctorKey === null) {
    return (
      <ConsultationUnavailable
        title="Consulta indisponível nesta aba"
        description="A chave do médico fica só na aba em que a consulta foi criada. Volte a essa aba ou crie uma nova consulta."
      />
    );
  }
  if (context?.error === 'not-found') {
    return (
      <>
        {live}
        <NotFound />
      </>
    );
  }

  const error =
    wakeup.status === 'failed'
      ? WAKE_FAILED_MESSAGE
      : context?.signalingConnection === 'disconnected'
        ? DISCONNECTED_MESSAGE
        : context?.error
          ? describeLobbyError(context.error, 'doctor')
          : null;

  return (
    <>
      {live}
      <section className="flex flex-col gap-8">
        <title>Consulta (médico) · Teleconsulta</title>
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Consulta: médico
          </h1>
          <p className="max-w-prose text-muted-foreground">
            Teste a câmera e o microfone enquanto espera o paciente.
          </p>
        </div>
        <ServerWakeupNotice wakeup={wakeup} />
        <ConnectionNotice connection={context?.signalingConnection ?? null} />
        <AlertRegion message={error} />

        <DoctorLobbyPanel
          snapshot={snapshot}
          onAdmit={() => send({ type: 'ADMIT' })}
          onDeny={() => send({ type: 'DENY' })}
        />
        {!finished && (
          <>
            <PatientLinkPanel consultationId={consultationId} />
            <section
              aria-labelledby="devices-title"
              className="flex flex-col gap-4"
            >
              <h2 id="devices-title" className="text-xl font-semibold">
                Câmera e microfone
              </h2>
              <PreCallPanel media={media} />
            </section>
          </>
        )}
      </section>
    </>
  );
}

export default DoctorPage;
