import { CALL_STATES } from './call-states.js';

describe('CALL_STATES', () => {
  it('lists every state of the call, without duplicates', () => {
    expect(CALL_STATES).toEqual([
      'preCall',
      'lobby',
      'connecting',
      'connected',
      'reconnecting',
      'ended',
      'denied',
    ]);
    expect(new Set(CALL_STATES).size).toBe(CALL_STATES.length);
  });
});
