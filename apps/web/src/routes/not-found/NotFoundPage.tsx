import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <section className="flex flex-col items-start gap-6">
      <title>Página não encontrada · Teleconsulta</title>
      <h1 className="text-3xl font-semibold tracking-tight">
        Página não encontrada
      </h1>
      <p className="max-w-prose text-muted-foreground">
        O endereço que você abriu não existe.
      </p>
      <Button asChild variant="outline">
        <Link to="/">Voltar para o início</Link>
      </Button>
    </section>
  );
}

export default NotFoundPage;
