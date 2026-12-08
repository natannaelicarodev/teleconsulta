import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

/**
 * The patient's screen after the doctor denied entry. Focus moves to the
 * title, so keyboard and screen reader users start reading from it.
 */
export function DeniedView() {
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    title.current?.focus();
  }, []);

  return (
    <section className="flex flex-col items-start gap-6">
      <title>Entrada recusada · Teleconsulta</title>
      <h1
        ref={title}
        tabIndex={-1}
        className="text-3xl font-semibold tracking-tight focus:outline-none"
      >
        Entrada recusada
      </h1>
      <p className="max-w-prose text-muted-foreground">
        O médico recusou a sua entrada nesta consulta.
      </p>
      <Button asChild variant="outline">
        <Link to="/">Voltar para o início</Link>
      </Button>
    </section>
  );
}

export default DeniedView;
