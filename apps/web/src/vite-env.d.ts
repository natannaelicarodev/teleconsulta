/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the signaling server; see src/lib/signaling-url.ts. */
  readonly VITE_SIGNALING_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
