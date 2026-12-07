import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export function HomePage() {
  return (
    <section className="flex flex-col items-start gap-6">
      <title>Teleconsulta</title>
      <h1 className="text-3xl font-semibold tracking-tight">Teleconsulta</h1>
      <p className="max-w-prose text-muted-foreground">
        Plataforma de teleconsulta entre médico e paciente com videochamada
        WebRTC. Projeto de portfólio com dados fictícios.
      </p>
      <Button asChild size="lg">
        <Link to="/pre-chamada">Testar câmera e microfone</Link>
      </Button>
    </section>
  );
}

export default HomePage;
