/* ------------------------------------------------------------------ *
 * Prize rounds
 *
 * A round lasts ten minutes. When it ends, the fastest run in each mode
 * wins that mode's prize, a prize row is written, and a fresh round
 * starts immediately.
 *
 * Writing the row is where this file stops. It records an obligation,
 * not a payment: the prize waits at "awaiting" until an operator
 * approves it from the CLI, and only that CLI can sign. Nothing in the
 * web process is able to move a token.
 *
 * A NOTE ON TRUST: times are reported by the browser that played them.
 * The floors and rate limits below reject the obviously impossible, but
 * a determined player can still post a fabricated time — verifying for
 * real would mean running the game on the server. Treat the standings as
 * social, and read the warning in the README before wiring a funded
 * treasury to it.
 * ------------------------------------------------------------------ */

import {
  PRIZE_STATUS,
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
  upsertPlayer,
} from './db.mjs'
import {
  PRIZE_AMOUNTS,
  TOKEN_SYMBOL,
  isValidWallet,
  normaliseWallet,
  payoutStatus,
  prizeFor,
} from './payouts.mjs'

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

export async function state() {
  const round = await currentRound(ROUND_MS)

  // Eight queries, and against Neon each one is its own HTTP round trip.
  // Awaited in sequence that is eight latencies for a payload the socket
  // pushes on every score; issued together it is one.
  const [boardRows, allTimeRows, prizes, totals] = await Promise.all([
    Promise.all(MODES.map((mode) => board(round.id, mode, 10))),
    Promise.all(MODES.map((mode) => allTime(mode, 10))),
    recentPrizes(9),
    stats(),
  ])

  const boards = {}
  const allTimeBoards = {}
  MODES.forEach((mode, i) => {
    boards[mode] = boardRows[i]
    allTimeBoards[mode] = allTimeRows[i]
  })

  return {
    round: {
      id: round.id,
      startedAt: round.started_at,
      endsAt: round.ends_at,
      lengthMs: ROUND_MS,
    },
    boards,
    allTime: allTimeBoards,
    prizes,
    payouts: payoutStatus(),
    token: TOKEN_SYMBOL,
    amounts: PRIZE_AMOUNTS,
    totals,
  }
}

/**
 * Telling everyone is not part of the thing that happened. A score that
 * was recorded stays recorded even if reading the board back fails, so
 * this reports rather than throws.
 */
async function push() {
  try {
    broadcast({ type: 'leaderboard', state: await state() })
  } catch (err) {
    console.error('[leaderboard] could not broadcast state:', err)
  }
}

/* ------------------------------------------------------------------ *
 * Player actions
 * ------------------------------------------------------------------ */

export async function identify({ playerId, nick }) {
  if (typeof playerId !== 'string' || playerId.length < 8 || playerId.length > 64) return null
  return upsertPlayer({ id: playerId, nick: nick || 'Anonymous' })
}

export async function setWallet({ playerId, nick, wallet }) {
  if (typeof playerId !== 'string' || !playerId) {
    return { ok: false, error: 'unknown player' }
  }
  if (!isValidWallet(wallet)) {
    return { ok: false, error: 'That is not a valid Solana address.' }
  }
  const normalised = normaliseWallet(wallet)
  await upsertPlayer({ id: playerId, nick: nick || 'Anonymous', wallet: normalised })
  await push()
  return { ok: true, wallet: normalised }
}

export async function submitScore({ playerId, nick, mode, seconds }) {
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
  if ((await scoresSince(playerId, Date.now() - RATE_WINDOW_MS)) >= RATE_MAX) {
    return { ok: false, error: 'too many submissions, slow down' }
  }

  const player = await upsertPlayer({ id: playerId, nick: nick || 'Anonymous' })
  const round = await currentRound(ROUND_MS)
  await addScore({ roundId: round.id, playerId, nick: player.nick, mode, seconds: value })
  await push()
  return { ok: true, roundId: round.id }
}

/* ------------------------------------------------------------------ *
 * Settlement
 * ------------------------------------------------------------------ */

export async function settleNow() {
  const round = await currentRound(ROUND_MS)

  for (const mode of MODES) {
    const [winner] = await board(round.id, mode, 1)
    if (!winner) continue

    const player = await getPlayer(winner.player_id)
    const wallet = player?.wallet ?? null
    const amount = prizeFor(mode)

    // addPrize is a no-op when this round and mode already have a row,
    // so settling twice cannot create a second obligation.
    const prize = await addPrize({
      roundId: round.id,
      mode,
      playerId: winner.player_id,
      nick: winner.nick,
      wallet,
      seconds: winner.seconds,
      amount,
      // No wallet means there is nobody to pay. Say so, rather than
      // leaving it looking like a transfer is on its way.
      status: wallet && amount > 0 ? PRIZE_STATUS.AWAITING : PRIZE_STATUS.UNCLAIMED,
    })

    if (prize && prize.status === PRIZE_STATUS.AWAITING) {
      console.log(
        `[prize] #${prize.id} ${mode}: ${amount} ${TOKEN_SYMBOL} to ${winner.nick} ` +
          `(${winner.seconds}s) — awaiting approval`,
      )
    }
  }

  // Only whoever actually closes the round opens the next one. Several
  // instances can arrive here together; settleRound returns null to all
  // but one of them, and without that check each would start a round.
  const settled = await settleRound(round.id)
  if (settled) await startRound(ROUND_MS)
  await push()
}

/**
 * The prize queue moves when an operator runs the CLI, so the server
 * only needs to notice that it changed and tell the browsers.
 */
export async function refresh() {
  await push()
}

let timer = null
let stopped = false

export function startScheduler() {
  stopped = false

  const tick = async () => {
    try {
      const round = await currentRound(ROUND_MS)
      if (Date.now() >= round.ends_at) await settleNow()
    } catch (err) {
      console.error('[round] settlement failed:', err)
    } finally {
      // Re-armed only once the awaited work is finished. A settlement
      // slower than the interval must not have a second tick running
      // through it, and the stopped flag covers a stop that lands while
      // one is still in flight.
      if (!stopped) timer = setTimeout(tick, 2000)
    }
  }

  tick()
}

export function stopScheduler() {
  stopped = true
  if (timer) clearTimeout(timer)
  timer = null
}
