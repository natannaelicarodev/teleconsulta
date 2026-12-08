/**
 * States of a call (see CLAUDE.md, "Estados da chamada").
 * The machine may use only these states: the waiting room (lobby-machine)
 * arrives in Etapa 2, and Etapa 3 adds the WebRTC ones.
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
