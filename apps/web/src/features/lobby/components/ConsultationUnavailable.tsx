import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

/** Full-page message when the consultation cannot be used in this tab. */
export function ConsultationUnavailable({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <section className="flex flex-col items-start gap-6">
      <title>{`${title} · Teleconsulta`}</title>
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="max-w-prose text-muted-foreground">{description}</p>
      <Button asChild variant="outline">
        <Link to="/">Voltar para o início</Link>
      </Button>
    </section>
  );
}

export default ConsultationUnavailable;
