import type { MediaError, MediaTarget } from '@teleconsulta/media';

export interface MediaErrorMessage {
  title: string;
  description: string;
  /** Trying again can help (not for an insecure page or old browser). */
  canRetry: boolean;
  /** Show the "how to allow the camera" steps. */
  showPermissionHelp: boolean;
}

// Portuguese needs the article and gender per device, so each target
// has its own phrases instead of one template.
const PHRASES: Record<
  MediaTarget,
  {
    access: string;
    none: string;
    inUse: string;
    notFound: string;
    turnOff: string;
  }
> = {
  camera: {
    access: 'Acesso à câmera bloqueado',
    none: 'Nenhuma câmera encontrada',
    inUse: 'A câmera está em uso',
    notFound: 'A câmera escolhida não foi encontrada',
    turnOff:
      'Conecte uma câmera ou desligue a câmera para continuar só com o microfone.',
  },
  microphone: {
    access: 'Acesso ao microfone bloqueado',
    none: 'Nenhum microfone encontrado',
    inUse: 'O microfone está em uso',
    notFound: 'O microfone escolhido não foi encontrado',
    turnOff:
      'Conecte um microfone ou desligue o microfone para continuar só com a câmera.',
  },
  'camera-and-microphone': {
    access: 'Acesso à câmera e ao microfone bloqueado',
    none: 'Câmera ou microfone não encontrado',
    inUse: 'A câmera ou o microfone está em uso',
    notFound: 'O dispositivo escolhido não foi encontrado',
    turnOff:
      'Confira se a câmera e o microfone estão conectados. Sem câmera, desligue-a para continuar só com o microfone.',
  },
};

export function describeMediaError(error: MediaError): MediaErrorMessage {
  switch (error.kind) {
    case 'permission-denied':
      return {
        title: PHRASES[error.target].access,
        description:
          'O navegador não deu permissão. Libere o acesso nas configurações do site e tente de novo.',
        canRetry: true,
        showPermissionHelp: true,
      };
    case 'no-device':
      return {
        title: PHRASES[error.target].none,
        description: PHRASES[error.target].turnOff,
        canRetry: true,
        showPermissionHelp: false,
      };
    case 'device-in-use':
      return {
        title: PHRASES[error.target].inUse,
        description:
          'Outro aplicativo ou aba pode estar usando o dispositivo. Feche-o e tente de novo.',
        canRetry: true,
        showPermissionHelp: false,
      };
    case 'device-not-found':
      return {
        title: PHRASES[error.target].notFound,
        description:
          'Ele pode ter sido desconectado. Conecte-o de novo ou escolha outro.',
        canRetry: true,
        showPermissionHelp: false,
      };
    case 'insecure-context':
      return {
        title: 'Conexão não segura',
        description:
          'O navegador só libera câmera e microfone em páginas com https. Abra o endereço com https.',
        canRetry: false,
        showPermissionHelp: false,
      };
    case 'unsupported':
      return {
        title: 'Navegador sem suporte a câmera e microfone',
        description:
          'Use uma versão recente do Chrome, Edge, Firefox ou Safari.',
        canRetry: false,
        showPermissionHelp: false,
      };
    case 'unknown':
      return {
        title: 'Não foi possível acessar a câmera e o microfone',
        description: `Aconteceu um erro inesperado (${error.name}). Tente de novo.`,
        canRetry: true,
        showPermissionHelp: false,
      };
  }
}

/**
 * Informational notice (role="status", not an error) for devices the
 * browser did not list. Without a camera the user can still go on.
 */
export function describeMissingDevices(missing: {
  camera: boolean;
  microphone: boolean;
}): string | null {
  if (missing.camera && missing.microphone) {
    return 'Nenhuma câmera ou microfone encontrado. Conecte um dispositivo para testar.';
  }
  if (missing.camera) {
    return 'Nenhuma câmera encontrada — você pode seguir só com o microfone.';
  }
  if (missing.microphone) {
    return 'Nenhum microfone encontrado — você pode seguir só com a câmera.';
  }
  return null;
}
