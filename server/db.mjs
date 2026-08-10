/* ------------------------------------------------------------------ *
 * Storage
 *
 * Postgres, reached through the driver seam in sql.mjs: Neon in
 * production, PGlite everywhere else. Everything a session needs to
 * survive a refresh — players, wallets, scores, rounds and prize
 * records — lives here.
 *
 * Every export is async. That is the whole cost of leaving SQLite:
 * node:sqlite is synchronous and no hosted Postgres can be, so the
 * callers had to follow.
 * ------------------------------------------------------------------ */

import { one, query, ready } from './sql.mjs'
import {
  FIND_DUPLICATE_PRIZES,
  MIGRATIONS,
  PRIZE_UNIQUE_INDEX,
  SCHEMA,
} from './schema.mjs'

/* ------------------------------------------------------------------ *
 * Row hydration
 *
 * Postgres returns BIGINT and COUNT(*) as strings, because they can
 * exceed what a JS number holds exactly. None of these columns can —
 * they are millisecond timestamps and row counts — but left alone a
 * created_at would arrive as "1754..." and quietly poison arithmetic.
 * Coerce at the boundary, once, rather than at every call site.
 * ------------------------------------------------------------------ */

const NUMERIC_COLUMNS = new Set([
  'round_id',
  'seconds',
  'amount',
  'attempts',
  'created_at',
  'updated_at',
  'approved_at',
  'paid_at',
  'started_at',
  'ends_at',
  'settled_at',
  'n',
  'total',
  'best',
  'wins',
])

/*
 * `id` is not in the set above, because it is only a number in three of
 * the four tables. Rounds, scores and prizes number theirs; a player's
 * id is the random string the browser generated for itself, and
 * Number()ing that gives NaN — which Postgres then rejects as a foreign
 * key, if you are lucky, and silently stores if you are not.
 */
const WITH_NUMERIC_ID = new Set([...NUMERIC_COLUMNS, 'id'])

function hydrate(row, columns = WITH_NUMERIC_ID) {
  if (row === null || row === undefined) return null
  const out = {}
  for (const [key, value] of Object.entries(row)) {
    out[key] = columns.has(key) && value !== null ? Number(value) : value
  }
  return out
}

const hydrateAll = (rows, columns) => rows.map((row) => hydrate(row, columns))

/* ------------------------------------------------------------------ *
 * Setup
 *
 * Callers do not have to remember to initialise: every export below
 * awaits this first, and it resolves once however many race for it.
 * ------------------------------------------------------------------ */

let setup = null

async function ensureUniquePrizes() {
  const duplicates = await query(FIND_DUPLICATE_PRIZES)

  if (duplicates.length === 0) {
    await query(PRIZE_UNIQUE_INDEX)
    return
  }

  // Deleting payment history to satisfy a constraint would be worse
  // than running without it. Say so loudly and leave the rows alone.
  console.warn(
    `[db] ${duplicates.length} duplicate prize row(s) predate the unique index; ` +
      'it was not created. Resolve them with: node tools/treasury.mjs prizes',
  )
}

async function migrate() {
  await ready()
  for (const statement of SCHEMA) await query(statement)
  for (const statement of MIGRATIONS) await query(statement)
  await ensureUniquePrizes()
}

export function init() {
  if (!setup) setup = migrate()
  return setup
}

/* ------------------------------------------------------------------ *
 * Players
 * ------------------------------------------------------------------ */

export async function upsertPlayer({ id, nick, wallet = null }) {
  await init()
  const now = Date.now()
  await query(
    `INSERT INTO players (id, nick, wallet, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET
       nick = EXCLUDED.nick,
       -- A wallet is only ever set or replaced explicitly; a plain score
       -- submission must never blank one out.
       wallet = COALESCE(EXCLUDED.wallet, players.wallet),
       updated_at = EXCLUDED.updated_at`,
    [id, nick, wallet, now, now],
  )
  return getPlayer(id)
}

export async function getPlayer(id) {
  await init()
  // NUMERIC_COLUMNS, not the default: a player's id is text.
  return hydrate(await one('SELECT * FROM players WHERE id = $1', [id]), NUMERIC_COLUMNS)
}

/* ------------------------------------------------------------------ *
 * Rounds
 * ------------------------------------------------------------------ */

export async function currentRound(lengthMs) {
  await init()
  const open = await one(
    'SELECT * FROM rounds WHERE settled_at IS NULL ORDER BY id DESC LIMIT 1',
  )
  if (open) return hydrate(open)
  return startRound(lengthMs)
}

/**
 * Closes a round, and says whether this caller is the one that closed it.
 * Returns null when it was already settled.
 *
 * On one process that distinction never mattered. On Vercel there may be
 * several instances, each running the scheduler, and they can reach the
 * end of a round in the same second — the prize rows survive that
 * (one per round and mode, enforced by the database) but without this
 * every instance would also start a round of its own.
 */
export async function settleRound(id) {
  await init()
  return hydrate(
    await one(
      'UPDATE rounds SET settled_at = $1 WHERE id = $2 AND settled_at IS NULL RETURNING *',
      [Date.now(), id],
    ),
  )
}

export async function startRound(lengthMs) {
  await init()
  const now = Date.now()
  return hydrate(
    await one('INSERT INTO rounds (started_at, ends_at) VALUES ($1, $2) RETURNING *', [
      now,
      now + lengthMs,
    ]),
  )
}

/* ------------------------------------------------------------------ *
 * Scores
 * ------------------------------------------------------------------ */

export async function addScore({ roundId, playerId, nick, mode, seconds }) {
  await init()
  await query(
    `INSERT INTO scores (round_id, player_id, nick, mode, seconds, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [roundId, playerId, nick, mode, seconds, Date.now()],
  )
}

/** Best run per player for a mode in one round, fastest first. */
export async function board(roundId, mode, limit = 10) {
  await init()
  return hydrateAll(
    await query(
      // DISTINCT ON keeps one row per player and takes the nick from
      // their fastest run. SQLite's bare-column GROUP BY picked an
      // arbitrary one; grouping by nick as well would split a player who
      // renamed into two entries.
      `SELECT * FROM (
         SELECT DISTINCT ON (player_id) player_id, nick, seconds, created_at
           FROM scores
          WHERE round_id = $1 AND mode = $2
          ORDER BY player_id, seconds ASC, created_at ASC
       ) best
       ORDER BY seconds ASC, created_at ASC
       LIMIT $3`,
      [roundId, mode, limit],
    ),
  )
}

/** All-time best per player per mode, for the standing table. */
export async function allTime(mode, limit = 10) {
  await init()
  return hydrateAll(
    await query(
      `SELECT * FROM (
         SELECT DISTINCT ON (player_id) player_id, nick, seconds
           FROM scores
          WHERE mode = $1
          ORDER BY player_id, seconds ASC, created_at ASC
       ) best
       ORDER BY seconds ASC
       LIMIT $2`,
      [mode, limit],
    ),
  )
}

export async function scoresSince(playerId, since) {
  await init()
  const row = await one(
    'SELECT COUNT(*) AS n FROM scores WHERE player_id = $1 AND created_at > $2',
    [playerId, since],
  )
  return Number(row?.n ?? 0)
}

export async function playerStats(playerId) {
  await init()
  return hydrateAll(
    await query(
      `SELECT mode, MIN(seconds) AS best, COUNT(*) AS wins
         FROM scores WHERE player_id = $1 GROUP BY mode`,
      [playerId],
    ),
  )
}

/* ------------------------------------------------------------------ *
 * Prizes
 * ------------------------------------------------------------------ */

/**
 * Prize lifecycle. Every transition is one function below, so the set of
 * legal moves is readable in one place:
 *
 *   unclaimed                       winner never entered a wallet
 *   awaiting  -> approved           an operator released it
 *             -> rejected           an operator declined it
 *   approved  -> sending            transaction submitted, signature known
 *   sending   -> sent               confirmed on chain
 *             -> approved           never landed; safe to try again
 *   failed    -> approved           operator retried it
 */
export const PRIZE_STATUS = Object.freeze({
  UNCLAIMED: 'unclaimed',
  AWAITING: 'awaiting',
  APPROVED: 'approved',
  SENDING: 'sending',
  SENT: 'sent',
  FAILED: 'failed',
  REJECTED: 'rejected',
})

/**
 * Writes the prize for a round and mode. Returns the existing row if one
 * is already there — settling the same round twice must never create a
 * second obligation to pay.
 */
export async function addPrize(prize) {
  await init()
  const now = Date.now()
  const created = await one(
    `INSERT INTO prizes
       (round_id, mode, player_id, nick, wallet, seconds, amount, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (round_id, mode) DO NOTHING
     RETURNING *`,
    [
      prize.roundId,
      prize.mode,
      prize.playerId,
      prize.nick,
      prize.wallet,
      prize.seconds,
      prize.amount,
      prize.status,
      now,
      now,
    ],
  )
  if (created) return hydrate(created)

  return hydrate(
    await one('SELECT * FROM prizes WHERE round_id = $1 AND mode = $2', [
      prize.roundId,
      prize.mode,
    ]),
  )
}

export async function getPrize(id) {
  await init()
  return hydrate(await one('SELECT * FROM prizes WHERE id = $1', [id]))
}

/**
 * Moves a prize to a new status, but only from one it is allowed to
 * leave. Returns the updated row, or null when the row had moved on —
 * which is how two operators running the CLI at once stay honest.
 */
export async function transitionPrize(id, from, to) {
  await init()
  const allowed = Array.isArray(from) ? from : [from]
  return hydrate(
    await one(
      `UPDATE prizes
          SET status = $1, updated_at = $2
        WHERE id = $3 AND status = ANY($4)
       RETURNING *`,
      [to, Date.now(), id, allowed],
    ),
  )
}

export async function approvePrize(id) {
  await init()
  const now = Date.now()
  return hydrate(
    await one(
      `UPDATE prizes
          SET status = 'approved', approved_at = $1, updated_at = $2, error = NULL
        WHERE id = $3 AND status = ANY(ARRAY['awaiting', 'failed'])
       RETURNING *`,
      [now, now, id],
    ),
  )
}

/**
 * Records the signature before the transaction is confirmed. A crash
 * between submitting and confirming then leaves evidence on the row
 * instead of a prize that looks unpaid and gets sent a second time.
 */
export async function markSending(id, signature) {
  await init()
  return hydrate(
    await one(
      `UPDATE prizes
          SET status = 'sending', signature = $1, attempts = attempts + 1,
              updated_at = $2, error = NULL
        WHERE id = $3 AND status = ANY(ARRAY['approved', 'sending'])
       RETURNING *`,
      [signature, Date.now(), id],
    ),
  )
}

export async function markSent(id, signature = null) {
  await init()
  const now = Date.now()
  return hydrate(
    await one(
      `UPDATE prizes
          SET status = 'sent', signature = COALESCE($1, signature),
              paid_at = $2, updated_at = $3, error = NULL
        WHERE id = $4 AND status = ANY(ARRAY['sending', 'approved'])
       RETURNING *`,
      [signature, now, now, id],
    ),
  )
}

export async function markFailed(id, error) {
  await init()
  return hydrate(
    await one(
      `UPDATE prizes SET status = 'failed', error = $1, updated_at = $2
        WHERE id = $3
       RETURNING *`,
      [String(error).slice(0, 500), Date.now(), id],
    ),
  )
}

export async function recentPrizes(limit = 12) {
  await init()
  return hydrateAll(await query('SELECT * FROM prizes ORDER BY id DESC LIMIT $1', [limit]))
}

export async function prizesByStatus(statuses, limit = 100) {
  await init()
  const list = Array.isArray(statuses) ? statuses : [statuses]
  return hydrateAll(
    await query(
      'SELECT * FROM prizes WHERE status = ANY($1) ORDER BY id ASC LIMIT $2',
      [list, limit],
    ),
  )
}

/** Totals for the daily ceiling, counted from what actually moved. */
export async function paidSince(since) {
  await init()
  const row = await one(
    `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n
       FROM prizes
      WHERE status = ANY(ARRAY['sending', 'sent'])
        AND COALESCE(paid_at, updated_at) > $1`,
    [since],
  )
  return { total: Number(row?.total ?? 0), count: Number(row?.n ?? 0) }
}

export async function stats() {
  await init()
  const row = await one(`
    SELECT
      (SELECT COUNT(*) FROM players)                          AS players,
      (SELECT COUNT(*) FROM scores)                           AS games,
      (SELECT COUNT(*) FROM players WHERE wallet IS NOT NULL) AS wallets
  `)
  return {
    players: Number(row?.players ?? 0),
    games: Number(row?.games ?? 0),
    wallets: Number(row?.wallets ?? 0),
  }
}
