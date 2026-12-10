import type { LobbyError } from '@teleconsulta/call-machine';
import type { ParticipantRole } from '@teleconsulta/contracts';

export const ROOM_FULL_MESSAGE =
  'Esta consulta já tem um paciente conectado. Se era você, tente de novo em cerca de 1 minuto.';

const CONNECTION_PROBLEM =
  'Não foi possível falar com o servidor. Tente de novo em alguns segundos.';

/** Message for an error the waiting room reports (role="alert"). */
export function describeLobbyError(
  error: LobbyError,
  role: ParticipantRole,
): string {
  switch (error) {
    case 'not-found':
      return 'Consulta não encontrada ou expirada.';
    case 'room-full':
      return ROOM_FULL_MESSAGE;
    case 'forbidden':
      return role === 'doctor'
        ? 'A chave do médico não vale para esta consulta. Crie uma nova consulta.'
        : 'Não foi possível entrar nesta consulta com este link.';
    case 'not-admitted':
      return 'O paciente não está mais na sala de espera.';
    case 'invalid-payload':
      return 'Os dados enviados são inválidos. Confira o nome e tente de novo.';
    case 'rate-limited':
      // Only media:state is limited today; kept here so every error has a
      // message.
      return 'Muitas mensagens em pouco tempo. Tente de novo em alguns segundos.';
    case 'timeout':
    case 'disconnected':
    case 'invalid-response':
      return CONNECTION_PROBLEM;
  }
}
