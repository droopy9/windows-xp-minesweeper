/* ------------------------------------------------------------------ *
 * $WINDOWS prize configuration
 *
 * THIS MODULE CANNOT MOVE MONEY, AND THAT IS THE POINT.
 *
 * It reads public configuration — the mint, the symbol, the prize
 * amounts — and validates the wallet addresses players type in. The
 * treasury secret is never read here, so the long-running web server
 * has nothing to sign with. Payment lives in tools/chain.mjs, reached
 * only by an operator running the CLI:
 *
 *   node tools/treasury.mjs prizes     see who is owed what
 *   node tools/treasury.mjs approve 7  release one prize
 *   node tools/treasury.mjs pay        send everything approved
 *
 * Winners are recorded either way. Nothing is transferred until a human
 * approves it, which is what keeps a fabricated time from being able to
 * empty the treasury on its own.
 * ------------------------------------------------------------------ */

import { PublicKey } from '@solana/web3.js'

const MINT = (process.env.WINDOWS_TOKEN_MINT ?? '').trim()
const RPC = (process.env.SOLANA_RPC_URL ?? '').trim()

/** Public address only — shown on the leaderboard, never signed with. */
const TREASURY_ADDRESS = (process.env.TREASURY_ADDRESS ?? '').trim()

export const PRIZE_AMOUNTS = {
  beginner: Number(process.env.PRIZE_BEGINNER ?? 0),
  intermediate: Number(process.env.PRIZE_INTERMEDIATE ?? 0),
  expert: Number(process.env.PRIZE_EXPERT ?? 0),
}

export const TOKEN_SYMBOL = process.env.TOKEN_SYMBOL ?? '$WINDOWS'

/**
 * A ceiling the server refuses to record above, whatever the
 * environment says. It bounds a fat-fingered PRIZE_EXPERT before the
 * number ever reaches an operator's approval prompt.
 */
export const MAX_PRIZE = Number(process.env.MAX_PRIZE ?? 1_000_000)

/** True for a syntactically valid, on-curve Solana wallet address. */
export function isValidWallet(value) {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length < 32 || trimmed.length > 44) return false
  try {
    const key = new PublicKey(trimmed)
    // Program-derived addresses are off-curve and cannot own an ATA the
    // usual way, so reject them here rather than fail at transfer time.
    return PublicKey.isOnCurve(key.toBytes())
  } catch {
    return false
  }
}

export function normaliseWallet(value) {
  return new PublicKey(String(value).trim()).toBase58()
}

/** The prize for a mode, clamped to something an operator can survive. */
export function prizeFor(mode) {
  const configured = PRIZE_AMOUNTS[mode] ?? 0
  if (!Number.isFinite(configured) || configured <= 0) return 0
  return Math.min(configured, MAX_PRIZE)
}

export function payoutStatus() {
  const missing = []
  if (!MINT) missing.push('WINDOWS_TOKEN_MINT')
  if (!RPC) missing.push('SOLANA_RPC_URL')

  return {
    /** Payment is always operator-approved; there is no automatic mode. */
    mode: 'manual',
    /** Enough configuration to name the token a prize is denominated in. */
    configured: Boolean(MINT),
    symbol: TOKEN_SYMBOL,
    // Public information, and the desktop ticker needs it whether or not
    // a treasury exists yet.
    mint: MINT || null,
    treasury: TREASURY_ADDRESS || null,
    amounts: PRIZE_AMOUNTS,
    maxPrize: MAX_PRIZE,
    missing,
    error: null,
  }
}
