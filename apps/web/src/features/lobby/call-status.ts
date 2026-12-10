/**
 * Provisional text for the call states, until the call screen
 * (plano-etapa-3, PR 5) replaces it with video, controls and the end
 * screen. Null outside the call.
 */
export function callStatusText(
  state: string | null | undefined,
): string | null {
  switch (state) {
    case 'connecting':
      return 'Conectando…';
    case 'connected':
      return 'Conectado';
    case 'reconnecting':
      return 'Reconectando…';
    case 'ended':
      return 'Chamada encerrada';
    default:
      return null;
  }
}
