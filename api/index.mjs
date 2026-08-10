/* ------------------------------------------------------------------ *
 * Vercel entrypoint
 *
 * Vercel takes the default export — a plain node:http server with the
 * WebSocket server already attached — and drives it itself, so
 * server/index.mjs skips its own listen() when VERCEL is set.
 *
 * Everything under /api and the /ws upgrade is rewritten here by
 * vercel.json. The built site is served by the CDN from dist/, not by
 * this function.
 * ------------------------------------------------------------------ */

export { default } from '../server/index.mjs'
