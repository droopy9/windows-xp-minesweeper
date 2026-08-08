/* ------------------------------------------------------------------ *
 * Schema
 *
 * One statement per entry: the Neon HTTP driver takes a single statement
 * per call, and splitting a blob on semicolons is a trick that works
 * until a semicolon appears inside a string literal.
 *
 * Timestamps stay milliseconds-since-epoch in BIGINT rather than becoming
 * timestamptz. Every caller, the CLI and the browser already agree on
 * Date.now(); changing the unit would be a much wider edit than the port
 * needs, and buys nothing here.
 * ------------------------------------------------------------------ */

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS players (
     id          TEXT PRIMARY KEY,
     nick        TEXT NOT NULL,
     wallet      TEXT,
     created_at  BIGINT NOT NULL,
     updated_at  BIGINT NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS rounds (
     id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     started_at  BIGINT NOT NULL,
     ends_at     BIGINT NOT NULL,
     settled_at  BIGINT
   )`,

  `CREATE TABLE IF NOT EXISTS scores (
     id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     round_id    BIGINT NOT NULL REFERENCES rounds(id),
     player_id   TEXT NOT NULL REFERENCES players(id),
     nick        TEXT NOT NULL,
     mode        TEXT NOT NULL,
     seconds     INTEGER NOT NULL,
     created_at  BIGINT NOT NULL
   )`,

  `CREATE INDEX IF NOT EXISTS scores_round_mode ON scores (round_id, mode, seconds)`,
  `CREATE INDEX IF NOT EXISTS scores_player ON scores (player_id, created_at)`,

  `CREATE TABLE IF NOT EXISTS prizes (
     id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     round_id    BIGINT NOT NULL REFERENCES rounds(id),
     mode        TEXT NOT NULL,
     player_id   TEXT NOT NULL,
     nick        TEXT NOT NULL,
     wallet      TEXT,
     seconds     INTEGER NOT NULL,
     amount      DOUBLE PRECISION NOT NULL,
     status      TEXT NOT NULL,
     signature   TEXT,
     error       TEXT,
     attempts    INTEGER NOT NULL DEFAULT 0,
     created_at  BIGINT NOT NULL,
     updated_at  BIGINT,
     approved_at BIGINT,
     paid_at     BIGINT
   )`,

  `CREATE INDEX IF NOT EXISTS prizes_round ON prizes (round_id)`,
  `CREATE INDEX IF NOT EXISTS prizes_status ON prizes (status)`,
]

/* ------------------------------------------------------------------ *
 * Migrations
 *
 * Postgres has ADD COLUMN IF NOT EXISTS, so the PRAGMA table_info dance
 * the SQLite version needed is gone. These are no-ops on a database
 * created by SCHEMA above, and are kept for one already carrying rows —
 * a treasury table may hold real payment records.
 * ------------------------------------------------------------------ */

export const MIGRATIONS = [
  `ALTER TABLE prizes ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE prizes ADD COLUMN IF NOT EXISTS approved_at BIGINT`,
  `ALTER TABLE prizes ADD COLUMN IF NOT EXISTS updated_at BIGINT`,
  `UPDATE prizes SET updated_at = created_at WHERE updated_at IS NULL`,

  // "pending" used to mean "an automatic payout is on its way". Payment
  // is operator-approved now, so those rows wait on a human instead.
  `UPDATE prizes SET status = 'awaiting' WHERE status = 'pending'`,
]

/**
 * One prize per mode per round, enforced by the database rather than by
 * remembering to check. Settlement that throws halfway can then be run
 * again without paying anybody twice.
 *
 * Kept out of SCHEMA because it must not be created over rows that would
 * violate it — see ensureUniquePrizes() in db.mjs.
 */
export const PRIZE_UNIQUE_INDEX =
  'CREATE UNIQUE INDEX IF NOT EXISTS prizes_round_mode ON prizes (round_id, mode)'

export const FIND_DUPLICATE_PRIZES = `
  SELECT round_id, mode, COUNT(*) AS n
    FROM prizes
   GROUP BY round_id, mode
  HAVING COUNT(*) > 1
`
