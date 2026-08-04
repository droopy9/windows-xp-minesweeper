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

const insertPrizeStmt = db.prepare(`
  INSERT INTO prizes
    (round_id, mode, player_id, nick, wallet, seconds, amount, status, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  RETURNING *
`)

export function addPrize(prize) {
  return insertPrizeStmt.get(
    prize.roundId,
    prize.mode,
    prize.playerId,
    prize.nick,
    prize.wallet,
    prize.seconds,
    prize.amount,
    prize.status,
    Date.now(),
  )
}

const updatePrizeStmt = db.prepare(
  'UPDATE prizes SET status = ?, signature = ?, error = ?, paid_at = ? WHERE id = ?',
)

export function updatePrize(id, { status, signature = null, error = null }) {
  updatePrizeStmt.run(status, signature, error, status === 'sent' ? Date.now() : null, id)
}

const recentPrizesStmt = db.prepare(
  'SELECT * FROM prizes ORDER BY id DESC LIMIT ?',
)

export function recentPrizes(limit = 12) {
  return recentPrizesStmt.all(limit)
}

const pendingPrizesStmt = db.prepare(
  "SELECT * FROM prizes WHERE status = 'pending' AND wallet IS NOT NULL ORDER BY id ASC LIMIT ?",
)

export function pendingPrizes(limit = 20) {
  return pendingPrizesStmt.all(limit)
}

export function stats() {
  const players = db.prepare('SELECT COUNT(*) AS n FROM players').get()?.n ?? 0
  const games = db.prepare('SELECT COUNT(*) AS n FROM scores').get()?.n ?? 0
  const wallets =
    db.prepare('SELECT COUNT(*) AS n FROM players WHERE wallet IS NOT NULL').get()?.n ?? 0
  return { players, games, wallets }
}
