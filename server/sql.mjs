/* ------------------------------------------------------------------ *
 * The database driver
 *
 * Two of them, one dialect. Production talks to Neon over HTTP — there
 * is no connection to hold open, which is what a function that may be
 * frozen between requests actually needs. Everything else runs PGlite:
 * real Postgres compiled to WASM, in-process, no server and no network.
 *
 * The point of the seam is that both sides run the *same* SQL, so the
 * test suite exercises the dialect that ships. It is a driver swap, not
 * a second dialect to keep in step.
 * ------------------------------------------------------------------ */

let driver = null
let opening = null

async function open() {
  const url = process.env.DATABASE_URL

  if (url) {
    const { neon } = await import('@neondatabase/serverless')
    const sql = neon(url)
    return {
      kind: 'neon',
      // The HTTP driver returns the rows themselves, and refuses more
      // than one statement per call — hence the split in migrate().
      query: (text, params = []) => sql.query(text, params),
    }
  }

  const { PGlite } = await import('@electric-sql/pglite')
  // DB_PATH is a directory here rather than a file. Unset means memory,
  // which is what the tests want.
  const pg = await PGlite.create(process.env.DB_PATH ?? undefined)
  return {
    kind: 'pglite',
    query: async (text, params = []) => (await pg.query(text, params)).rows,
  }
}

/** Resolves once, however many callers race for it. */
export function ready() {
  if (!opening) {
    opening = open().then((d) => {
      driver = d
      return d
    })
  }
  return opening
}

export async function query(text, params = []) {
  const d = driver ?? (await ready())
  return d.query(text, params)
}

/** First row or null — the shape most callers here actually want. */
export async function one(text, params = []) {
  const rows = await query(text, params)
  return rows[0] ?? null
}

export async function driverKind() {
  return (driver ?? (await ready())).kind
}
