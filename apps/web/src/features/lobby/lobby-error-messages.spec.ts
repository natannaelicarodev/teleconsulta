import { ROOM_FULL_MESSAGE, describeLobbyError } from './lobby-error-messages';

describe('describeLobbyError', () => {
  it('has a message for rate-limited', () => {
    expect(describeLobbyError('rate-limited', 'patient')).toBe(
      'Muitas mensagens em pouco tempo. Tente de novo em alguns segundos.',
    );
  });

  it('keeps the existing messages', () => {
    expect(describeLobbyError('not-found', 'doctor')).toBe(
      'Consulta não encontrada ou expirada.',
    );
    expect(describeLobbyError('room-full', 'patient')).toBe(ROOM_FULL_MESSAGE);
  });
});
