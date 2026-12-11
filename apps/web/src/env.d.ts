/// <reference types="vite/client" />
declare const __DEMO__: boolean;

interface ImportMetaEnv {
  /** Basis-URL der API (Live-Build); ohne Wert gleiche Origin. */
  readonly VITE_API_URL?: string;
}
