/* ------------------------------------------------------------------ *
 * Storage
 *
 * node:sqlite ships with Node, so the leaderboard gets a real database
 * with no native build step. Everything a session needs to survive a
 * refresh — players, wallets, scores, rounds and prize records — lives
 * here.
 * ------------------------------------------------------------------ */

import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_PATH = resolve(fileURLToPath(new URL('./data/desktop.db', import.meta.url)))
const FILE = process.env.DB_PATH ?? DEFAULT_PATH

mkdirSync(dirname(FILE), { recursive: true })

export const db = new DatabaseSync(FILE)

db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    id          TEXT PRIMARY KEY,
    nick        TEXT NOT NULL,
    wallet      TEXT,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rounds (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at  INTEGER NOT NULL,
    ends_at     INTEGER NOT NULL,
    settled_at  INTEGER
  );

  CREATE TABLE IF NOT EXISTS scores (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id    INTEGER NOT NULL REFERENCES rounds(id),
    player_id   TEXT NOT NULL REFERENCES players(id),
    nick        TEXT NOT NULL,
    mode        TEXT NOT NULL,
    seconds     INTEGER NOT NULL,
    created_at  INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS scores_round_mode
    ON scores (round_id, mode, seconds);
  CREATE INDEX IF NOT EXISTS scores_player
    ON scores (player_id, created_at);

  CREATE TABLE IF NOT EXISTS prizes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id    INTEGER NOT NULL REFERENCES rounds(id),
    mode        TEXT NOT NULL,
    player_id   TEXT NOT NULL,
    nick        TEXT NOT NULL,
    wallet      TEXT,
    seconds     INTEGER NOT NULL,
    amount      REAL NOT NULL,
    status      TEXT NOT NULL,
    signature   TEXT,
    error       TEXT,
    created_at  INTEGER NOT NULL,
    paid_at     INTEGER
  );

  CREATE INDEX IF NOT EXISTS prizes_round ON prizes (round_id);
  CREATE INDEX IF NOT EXISTS prizes_status ON prizes (status);
`)

/* ------------------------------------------------------------------ *
 * Migrations
 *
 * The prize table predates the approval queue. Bring an existing file
 * up to date in place rather than asking an operator to drop a database
 * that may already hold real payment records.
 * ------------------------------------------------------------------ */

const prizeColumns = new Set(db.prepare('PRAGMA table_info(prizes)').all().map((c) => c.name))

if (!prizeColumns.has('attempts')) {
  db.exec('ALTER TABLE prizes ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0')
}
if (!prizeColumns.has('approved_at')) {
  db.exec('ALTER TABLE prizes ADD COLUMN approved_at INTEGER')
}
if (!prizeColumns.has('updated_at')) {
  db.exec('ALTER TABLE prizes ADD COLUMN updated_at INTEGER')
  db.exec('UPDATE prizes SET updated_at = created_at WHERE updated_at IS NULL')
}

// "pending" used to mean "an automatic payout is on its way". Payment is
// operator-approved now, so those rows are waiting on a human instead.
db.exec("UPDATE prizes SET status = 'awaiting' WHERE status = 'pending'")

/*
 * One prize per mode per round, enforced by the database rather than by
 * remembering to check. Settlement that throws halfway can then be run
 * again without paying anybody twice.
 */
const duplicatePrizes = db
  .prepare('SELECT round_id, mode, COUNT(*) AS n FROM prizes GROUP BY round_id, mode HAVING n > 1')
  .all()

if (duplicatePrizes.length === 0) {
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS prizes_round_mode ON prizes (round_id, mode)')
} else {
  // Deleting payment history to satisfy a constraint would be worse than
  // running without it. Say so loudly and leave the rows alone.
  console.warn(
    `[db] ${duplicatePrizes.length} duplicate prize row(s) predate the unique index; ` +
      'it was not created. Resolve them with: node tools/treasury.mjs prizes',
  )
}

/* ------------------------------------------------------------------ *
 * Players
 * ------------------------------------------------------------------ */

const upsertPlayerStmt = db.prepare(`
  INSERT INTO players (id, nick, wallet, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    nick = excluded.nick,
    -- A wallet is only ever set or replaced explicitly; a plain score
    -- submission must never blank one out.
    wallet = COALESCE(excluded.wallet, players.wallet),
    updated_at = excluded.updated_at
`)

export function upsertPlayer({ id, nick, wallet = null }) {
  const now = Date.now()
  upsertPlayerStmt.run(id, nick, wallet, now, now)
  return getPlayer(id)
}

const getPlayerStmt = db.prepare('SELECT * FROM players WHERE id = ?')

export function getPlayer(id) {
  return getPlayerStmt.get(id) ?? null
}

/* ------------------------------------------------------------------ *
 * Rounds
 * ------------------------------------------------------------------ */

const openRoundStmt = db.prepare(
  'SELECT * FROM rounds WHERE settled_at IS NULL ORDER BY id DESC LIMIT 1',
)
const insertRoundStmt = db.prepare(
  'INSERT INTO rounds (started_at, ends_at) VALUES (?, ?) RETURNING *',
)
const settleRoundStmt = db.prepare('UPDATE rounds SET settled_at = ? WHERE id = ?')

export function currentRound(lengthMs) {
  const open = openRoundStmt.get()
  if (open) return open
  const now = Date.now()
  return insertRoundStmt.get(now, now + lengthMs)
}

export function settleRound(id) {
  settleRoundStmt.run(Date.now(), id)
}

export function startRound(lengthMs) {
  const now = Date.now()
  return insertRoundStmt.get(now, now + lengthMs)
}

/* ------------------------------------------------------------------ *
 * Scores
 * ------------------------------------------------------------------ */

const insertScoreStmt = db.prepare(`
  INSERT INTO scores (round_id, player_id, nick, mode, seconds, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`)

export function addScore({ roundId, playerId, nick, mode, seconds }) {
  insertScoreStmt.run(roundId, playerId, nick, mode, seconds, Date.now())
}

/** Best run per player for a mode in one round, fastest first. */
const boardStmt = db.prepare(`
  SELECT player_id, nick, MIN(seconds) AS seconds, MAX(created_at) AS created_at
  FROM scores
  WHERE round_id = ? AND mode = ?
  GROUP BY player_id
  ORDER BY seconds ASC, created_at ASC
  LIMIT ?
`)

export function board(roundId, mode, limit = 10) {
  return boardStmt.all(roundId, mode, limit)
}

/** All-time best per player per mode, for the standing table. */
const allTimeStmt = db.prepare(`
  SELECT player_id, nick, MIN(seconds) AS seconds
  FROM scores
  WHERE mode = ?
  GROUP BY player_id
  ORDER BY seconds ASC
  LIMIT ?
`)

export function allTime(mode, limit = 10) {
  return allTimeStmt.all(mode, limit)
}

const recentByPlayerStmt = db.prepare(
  'SELECT COUNT(*) AS n FROM scores WHERE player_id = ? AND created_at > ?',
)

export function scoresSince(playerId, since) {
  return recentByPlayerStmt.get(playerId, since)?.n ?? 0
}

const playerStatsStmt = db.prepare(`
  SELECT mode, MIN(seconds) AS best, COUNT(*) AS wins
  FROM scores WHERE player_id = ? GROUP BY mode
`)

export function playerStats(playerId) {
  return playerStatsStmt.all(playerId)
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

const insertPrizeStmt = db.prepare(`
  INSERT INTO prizes
    (round_id, mode, player_id, nick, wallet, seconds, amount, status, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (round_id, mode) DO NOTHING
  RETURNING *
`)

const prizeForRoundStmt = db.prepare('SELECT * FROM prizes WHERE round_id = ? AND mode = ?')

/**
 * Writes the prize for a round and mode. Returns the existing row if one
 * is already there — settling the same round twice must never create a
 * second obligation to pay.
 */
export function addPrize(prize) {
  const now = Date.now()
  const created = insertPrizeStmt.get(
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
  )
  return created ?? prizeForRoundStmt.get(prize.roundId, prize.mode) ?? null
}

const getPrizeStmt = db.prepare('SELECT * FROM prizes WHERE id = ?')

export function getPrize(id) {
  return getPrizeStmt.get(id) ?? null
}

/**
 * Moves a prize to a new status, but only from one it is allowed to
 * leave. Returns the updated row, or null when the row had moved on —
 * which is how two operators running the CLI at once stay honest.
 */
const transitionStmt = db.prepare(`
  UPDATE prizes
     SET status = ?, updated_at = ?
   WHERE id = ? AND status IN (SELECT value FROM json_each(?))
  RETURNING *
`)

export function transitionPrize(id, from, to) {
  const allowed = Array.isArray(from) ? from : [from]
  return transitionStmt.get(to, Date.now(), id, JSON.stringify(allowed)) ?? null
}

const approveStmt = db.prepare(`
  UPDATE prizes
     SET status = 'approved', approved_at = ?, updated_at = ?, error = NULL
   WHERE id = ? AND status IN ('awaiting', 'failed')
  RETURNING *
`)

export function approvePrize(id) {
  const now = Date.now()
  return approveStmt.get(now, now, id) ?? null
}

/**
 * Records the signature before the transaction is confirmed. A crash
 * between submitting and confirming then leaves evidence on the row
 * instead of a prize that looks unpaid and gets sent a second time.
 */
const markSendingStmt = db.prepare(`
  UPDATE prizes
     SET status = 'sending', signature = ?, attempts = attempts + 1, updated_at = ?, error = NULL
   WHERE id = ? AND status IN ('approved', 'sending')
  RETURNING *
`)

export function markSending(id, signature) {
  return markSendingStmt.get(signature, Date.now(), id) ?? null
}

const markSentStmt = db.prepare(`
  UPDATE prizes
     SET status = 'sent', signature = COALESCE(?, signature), paid_at = ?, updated_at = ?, error = NULL
   WHERE id = ? AND status IN ('sending', 'approved')
  RETURNING *
`)

export function markSent(id, signature = null) {
  const now = Date.now()
  return markSentStmt.get(signature, now, now, id) ?? null
}

const markFailedStmt = db.prepare(`
  UPDATE prizes SET status = 'failed', error = ?, updated_at = ? WHERE id = ?
  RETURNING *
`)

export function markFailed(id, error) {
  return markFailedStmt.get(String(error).slice(0, 500), Date.now(), id) ?? null
}

const recentPrizesStmt = db.prepare('SELECT * FROM prizes ORDER BY id DESC LIMIT ?')

export function recentPrizes(limit = 12) {
  return recentPrizesStmt.all(limit)
}

const prizesByStatusStmt = db.prepare(`
  SELECT * FROM prizes
   WHERE status IN (SELECT value FROM json_each(?))
   ORDER BY id ASC
   LIMIT ?
`)

export function prizesByStatus(statuses, limit = 100) {
  const list = Array.isArray(statuses) ? statuses : [statuses]
  return prizesByStatusStmt.all(JSON.stringify(list), limit)
}

/** Totals for the daily ceiling, counted from what actually moved. */
const paidSinceStmt = db.prepare(`
  SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n
    FROM prizes
   WHERE status IN ('sending', 'sent') AND COALESCE(paid_at, updated_at) > ?
`)

export function paidSince(since) {
  const row = paidSinceStmt.get(since)
  return { total: row?.total ?? 0, count: row?.n ?? 0 }
}

export function stats() {
  const players = db.prepare('SELECT COUNT(*) AS n FROM players').get()?.n ?? 0
  const games = db.prepare('SELECT COUNT(*) AS n FROM scores').get()?.n ?? 0
  const wallets =
    db.prepare('SELECT COUNT(*) AS n FROM players WHERE wallet IS NOT NULL').get()?.n ?? 0
  return { players, games, wallets }
}
