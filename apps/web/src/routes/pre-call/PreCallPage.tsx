import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { PreCallPanel } from '@/features/devices/components/PreCallPanel';

export function PreCallPage() {
  return (
    <section className="flex flex-col gap-6">
      <title>Pré-chamada · Teleconsulta</title>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Pré-chamada</h1>
        <p className="max-w-prose text-muted-foreground">
          Teste a câmera e o microfone antes da consulta.
        </p>
      </div>

      <PreCallPanel />

      <Button asChild variant="outline" className="self-start">
        <Link to="/">Voltar para o início</Link>
      </Button>
    </section>
  );
}

export default PreCallPage;
