import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** The link the doctor sends to the patient, with copy and open buttons. */
export function PatientLinkPanel({
  consultationId,
}: {
  consultationId: string;
}) {
  const link = `${window.location.origin}/consulta/${consultationId}`;
  const [copyStatus, setCopyStatus] = useState('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus('Link copiado');
    } catch (error: unknown) {
      // Clipboard blocked (permission, insecure context): the field stays
      // there to copy by hand.
      console.warn('Could not copy the patient link', error);
      setCopyStatus(
        'Não foi possível copiar. Selecione o link e copie manualmente.',
      );
    }
  };

  return (
    <section
      aria-labelledby="patient-link-title"
      className="flex flex-col gap-3"
    >
      <h2 id="patient-link-title" className="text-xl font-semibold">
        Link do paciente
      </h2>
      <p className="max-w-prose text-muted-foreground">
        Envie este link ao paciente. Ele entra na sala de espera e você decide
        quando admitir.
      </p>
      <label htmlFor="patient-link" className="font-medium">
        Link da consulta
      </label>
      <input
        id="patient-link"
        readOnly
        value={link}
        onFocus={(event) => event.currentTarget.select()}
        className="w-full min-w-0 rounded-md border px-3 py-2 font-mono text-sm"
      />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void copy()}>Copiar link</Button>
        <Button asChild variant="outline">
          <a href={link} target="_blank" rel="noopener noreferrer">
            Abrir como paciente em nova aba
          </a>
        </Button>
      </div>
      <p role="status" className="text-muted-foreground">
        {copyStatus}
      </p>
    </section>
  );
}

export default PatientLinkPanel;
