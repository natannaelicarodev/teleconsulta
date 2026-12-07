import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export function PreCallPage() {
  return (
    <section className="flex flex-col items-start gap-6">
      <title>Pré-chamada · Teleconsulta</title>
      <h1 className="text-3xl font-semibold tracking-tight">Pré-chamada</h1>
      <p className="max-w-prose text-muted-foreground">
        Aqui você vai testar a câmera e o microfone antes da consulta.
      </p>
      <Button asChild variant="outline">
        <Link to="/">Voltar para o início</Link>
      </Button>
    </section>
  );
}

export default PreCallPage;
