import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlertRegion } from '@/components/AlertRegion';
import { LiveRegion } from '@/components/LiveRegion';
import { Button } from '@/components/ui/button';
import { ApiError, createConsultation } from '@/features/consultations/api';
import { saveDoctorKey } from '@/features/consultations/consultation-storage';
import { useSignalingConfig } from '@/features/consultations/SignalingConfigProvider';
import {
  describeHomeChange,
  viewKey,
} from '@/features/lobby/lobby-announcements';
import { useAnnouncement } from '@/features/lobby/useAnnouncement';
import { WAKE_FAILED_MESSAGE } from '@/features/server-wakeup/ServerWakeupNotice';
import { useServerWakeup } from '@/features/server-wakeup/useServerWakeup';

function createErrorMessage(error: Error): string {
  return error instanceof ApiError && error.kind === 'capacity'
    ? 'O servidor atingiu o limite de consultas abertas. Tente de novo em alguns minutos.'
    : 'Não foi possível criar a consulta. Tente de novo.';
}

export function HomePage() {
  const navigate = useNavigate();
  const { baseUrl } = useSignalingConfig();
  const [requested, setRequested] = useState(false);
  const wakeup = useServerWakeup({ enabled: requested });
  const create = useMutation({
    mutationFn: () => createConsultation(baseUrl),
    onSuccess: ({ consultationId, doctorKey }) => {
      saveDoctorKey(consultationId, doctorKey);
      void navigate(`/medico/${consultationId}`);
    },
  });
  const { mutate } = create;
  const createIdle = create.isIdle;

  // The consultation is created once the server answers GET /health.
  useEffect(() => {
    if (requested && wakeup.status === 'ready' && createIdle) {
      mutate();
    }
  }, [requested, wakeup.status, createIdle, mutate]);

  const announcement = useAnnouncement(
    { wake: wakeup.status },
    viewKey,
    describeHomeChange,
  );
  const busy = requested && wakeup.status !== 'failed' && !create.isError;
  const error =
    wakeup.status === 'failed'
      ? WAKE_FAILED_MESSAGE
      : create.error
        ? createErrorMessage(create.error)
        : null;

  // Also the retry: after a failure, the same button tries again.
  const start = () => {
    if (busy) {
      return;
    }
    if (wakeup.status === 'failed') {
      wakeup.retry();
    }
    if (create.isError) {
      create.reset();
    }
    setRequested(true);
  };

  return (
    <section className="flex flex-col items-start gap-6">
      <title>Teleconsulta</title>
      <h1 className="text-3xl font-semibold tracking-tight">Teleconsulta</h1>
      <p className="max-w-prose text-muted-foreground">
        Plataforma de teleconsulta entre médico e paciente com videochamada
        WebRTC. Projeto de portfólio com dados fictícios.
      </p>
      <p className="max-w-prose text-muted-foreground">
        O médico cria a consulta e envia o link ao paciente, que entra por ele.
      </p>
      <LiveRegion message={announcement} />
      {/* aria-disabled instead of disabled: the button keeps keyboard focus
          while the consultation is created. */}
      <Button
        size="lg"
        aria-disabled={busy}
        className="aria-disabled:opacity-60"
        onClick={start}
      >
        Entrar como médico
      </Button>
      {busy && (
        <p className="text-muted-foreground">
          {wakeup.status === 'waking'
            ? 'Acordando o servidor, isso pode levar alguns segundos…'
            : 'Criando a consulta…'}
        </p>
      )}
      <AlertRegion message={error} />
      <Button asChild variant="outline">
        <Link to="/pre-chamada">Testar câmera e microfone</Link>
      </Button>
    </section>
  );
}

export default HomePage;
