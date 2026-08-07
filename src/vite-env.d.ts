/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * The $WINDOWS mint, for the desktop ticker. Only needed when the API
   * is not configured for payouts — a running server publishes the mint
   * over the socket and that always wins.
   */
  readonly VITE_TOKEN_CA?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
