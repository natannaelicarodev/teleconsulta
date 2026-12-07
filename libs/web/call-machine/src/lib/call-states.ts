/**
 * States of a call (see CLAUDE.md, "Estados da chamada").
 * The XState machine arrives in Etapa 3; this list is its contract.
 */
export const CALL_STATES = [
  'preCall',
  'lobby',
  'connecting',
  'connected',
  'reconnecting',
  'ended',
  'denied',
] as const;

export type CallState = (typeof CALL_STATES)[number];
