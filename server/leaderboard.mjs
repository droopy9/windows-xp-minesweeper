/* ------------------------------------------------------------------ *
 * Prize rounds
 *
 * A round lasts ten minutes. When it ends, the fastest run in each mode
 * wins that mode's prize, a prize row is written, and a fresh round
 * starts immediately.
 *
 * A NOTE ON TRUST: times are reported by the browser that played them.
 * The floors and rate limits below reject the obviously impossible, but
 * a determined player can still post a fabricated time — verifying for
 * real would mean running the game on the server. Treat the standings as
 * social, and read the warning in the README before wiring a funded
 * treasury to it.
 * ------------------------------------------------------------------ */

import {
  addPrize,
  addScore,
  allTime,
  board,
  currentRound,
  getPlayer,
  recentPrizes,
  scoresSince,
  settleRound,
  startRound,
  stats,
  updatePrize,
  upsertPlayer,
  pendingPrizes,
} from './db.mjs'
import { PRIZE_AMOUNTS, TOKEN_SYMBOL, isValidWallet, normaliseWallet, payoutStatus, sendPrize } from './payouts.mjs'

export const MODES = ['beginner', 'intermediate', 'expert']

export const ROUND_MS = Number(process.env.ROUND_MS ?? 10 * 60 * 1000)

/** Below these, a time is not physically plausible for the board size. */
const FLOOR = { beginner: 1, intermediate: 5, expert: 20 }

const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_MAX = 30

let broadcast = () => {}

export function onChange(fn) {
  broadcast = typeof fn === 'function' ? fn : () => {}
}

/* ------------------------------------------------------------------ *
 * State
 * ------------------------------------------------------------------ */

export function state() {
  const round = currentRound(ROUND_MS)
  const boards = {}
  const allTimeBoards = {}
  for (const mode of MODES) {
    boards[mode] = board(round.id, mode, 10)
    allTimeBoards[mode] = allTime(mode, 10)
  }

  return {
    round: {
      id: round.id,
      startedAt: round.started_at,
      endsAt: round.ends_at,
      lengthMs: ROUND_MS,
    },
    boards,
    allTime: allTimeBoards,
    prizes: recentPrizes(9),
    payouts: payoutStatus(),
    token: TOKEN_SYMBOL,
    amounts: PRIZE_AMOUNTS,
    totals: stats(),
  }
}

function push() {
  broadcast({ type: 'leaderboard', state: state() })
}

/* ------------------------------------------------------------------ *
 * Player actions
 * ------------------------------------------------------------------ */

export function identify({ playerId, nick }) {
  if (typeof playerId !== 'string' || playerId.length < 8 || playerId.length > 64) return null
  return upsertPlayer({ id: playerId, nick: nick || 'Anonymous' })
}

export function setWallet({ playerId, nick, wallet }) {
  if (typeof playerId !== 'string' || !playerId) {
    return { ok: false, error: 'unknown player' }
  }
  if (!isValidWallet(wallet)) {
    return { ok: false, error: 'That is not a valid Solana address.' }
  }
  const normalised = normaliseWallet(wallet)
  upsertPlayer({ id: playerId, nick: nick || 'Anonymous', wallet: normalised })
  push()
  return { ok: true, wallet: normalised }
}

export function submitScore({ playerId, nick, mode, seconds }) {
  if (!MODES.includes(mode)) return { ok: false, error: 'unknown mode' }
  if (typeof playerId !== 'string' || playerId.length < 8) {
    return { ok: false, error: 'unknown player' }
  }

  const value = Math.round(Number(seconds))
  if (!Number.isFinite(value) || value < 1 || value > 999) {
    return { ok: false, error: 'implausible time' }
  }
  if (value < FLOOR[mode]) {
    return { ok: false, error: `a ${mode} board cannot be cleared in ${value}s` }
  }
  if (scoresSince(playerId, Date.now() - RATE_WINDOW_MS) >= RATE_MAX) {
    return { ok: false, error: 'too many submissions, slow down' }
  }

  const player = upsertPlayer({ id: playerId, nick: nick || 'Anonymous' })
  const round = currentRound(ROUND_MS)
  addScore({ roundId: round.id, playerId, nick: player.nick, mode, seconds: value })
  push()
  return { ok: true, roundId: round.id }
}

/* ------------------------------------------------------------------ *
 * Settlement
 * ------------------------------------------------------------------ */

async function payIfPossible(prize) {
  const status = payoutStatus()
  if (!status.enabled || !prize.wallet || !(prize.amount > 0)) return

  try {
    const signature = await sendPrize({ wallet: prize.wallet, amount: prize.amount })
    updatePrize(prize.id, { status: 'sent', signature })
    console.log(`[prize] paid ${prize.amount} ${TOKEN_SYMBOL} to ${prize.wallet} (${signature})`)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    updatePrize(prize.id, { status: 'failed', error: message })
    console.warn(`[prize] payout failed for #${prize.id}: ${message}`)
  }
}

export async function settleNow() {
  const round = currentRound(ROUND_MS)

  for (const mode of MODES) {
    const [winner] = board(round.id, mode, 1)
    if (!winner) continue

    const player = getPlayer(winner.player_id)
    const wallet = player?.wallet ?? null
    const amount = PRIZE_AMOUNTS[mode] ?? 0

    const prize = addPrize({
      roundId: round.id,
      mode,
      playerId: winner.player_id,
      nick: winner.nick,
      wallet,
      seconds: winner.seconds,
      amount,
      // No wallet means there is nobody to pay; say so rather than
      // leaving it looking like a transfer is on its way.
      status: wallet ? 'pending' : 'unclaimed',
    })

    if (wallet) await payIfPossible(prize)
  }

  settleRound(round.id)
  startRound(ROUND_MS)
  push()
}

/** Retries prizes that were recorded while payouts were switched off. */
export async function drainPending() {
  if (!payoutStatus().enabled) return
  for (const prize of pendingPrizes(10)) {
    await payIfPossible(prize)
  }
  push()
}

let timer = null

export function startScheduler() {
  const tick = async () => {
    try {
      const round = currentRound(ROUND_MS)
      if (Date.now() >= round.ends_at) await settleNow()
      else await drainPending()
    } catch (err) {
      console.error('[round] settlement failed:', err)
    }
    timer = setTimeout(tick, 2000)
  }
  tick()
}

export function stopScheduler() {
  if (timer) clearTimeout(timer)
  timer = null
}
