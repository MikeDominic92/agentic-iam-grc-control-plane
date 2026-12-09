/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "browser" pins the deterministic in-browser engine (Netlify build). */
  readonly VITE_APP_MODE?: string;
  /** "true" lets the client call a live FastAPI backend at /api. */
  readonly VITE_API_ENABLED?: string;
}

declare module '*.json' {
  const value: unknown;
  export default value;
}
