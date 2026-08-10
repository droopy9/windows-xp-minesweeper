/* ------------------------------------------------------------------ *
 * The lobby
 *
 * One process can keep the roster in a Map and the chat log in an array,
 * and that is what `npm start` on a single box should do. Several
 * processes cannot: on Vercel two visitors may be served by two function
 * instances, and each would hold a lobby of its own — same page, two
 * different rooms, neither aware of the other.
 *
 * So this is a seam, like sql.mjs. Unconfigured it is exactly the old
 * in-memory lobby. Given an Upstash REST endpoint it puts the log and
 * the presence in Redis and every instance relays what the others wrote.
 *
 * WHY POLLING AND NOT PUB/SUB: a SUBSCRIBE is a connection held open,
 * and a function that may be frozen between requests cannot hold one.
 * Reading a short sorted set once a second is what survives being
 * frozen. It costs a command per second per *busy* instance — an idle
 * one polls nothing — which is well inside a free Upstash tier.
 *
 * The cost of the design is honest: a message reaches the sender's own
 * instance immediately and everyone else within POLL_MS.
 * ------------------------------------------------------------------ */

const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL ?? ''
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? ''

/** Shared only when there is somewhere to share to. */
export const SHARED = Boolean(URL_ && TOKEN)

export const POLL_MS = Number(process.env.LOBBY_POLL_MS ?? 1000)

/** Presence outlives a heartbeat comfortably, so a slow beat is not a kick. */
const PRESENCE_TTL_S = 45

const KEY = {
  seq: 'lobby:seq',
  log: 'lobby:log',
  instances: 'lobby:instances',
  presence: (id) => `lobby:presence:${id}`,
}

/* ------------------------------------------------------------------ *
 * Upstash over HTTP
 *
 * The REST API takes a command as a JSON array and answers { result }.
 * /pipeline takes an array of them and answers an array — which is what
 * keeps presence to one round trip instead of two.
 * ------------------------------------------------------------------ */

async function pipeline(commands, { signal } = {}) {
  const res = await fetch(`${URL_}/pipeline`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(commands),
    signal,
  })

  if (!res.ok) throw new Error(`upstash responded ${res.status}`)
  const body = await res.json()
  if (!Array.isArray(body)) throw new Error('upstash returned a malformed pipeline response')

  return body.map((entry) => {
    if (entry && entry.error) throw new Error(`upstash: ${entry.error}`)
    return entry?.result ?? null
  })
}

const command = async (...args) => (await pipeline([args]))[0]

/* ------------------------------------------------------------------ *
 * The in-memory lobby — one process, no dependencies
 * ------------------------------------------------------------------ */

function localLobby({ historyMax }) {
  const log = []
  let seq = 0
  let mine = []

  return {
    shared: false,

    async publish(entry) {
      seq += 1
      const stamped = { ...entry, seq }
      log.push(stamped)
      if (log.length > historyMax) log.shift()
      return stamped
    },

    async recent(limit) {
      return log.slice(-limit)
    },

    // Nothing else is writing, so there is never anything to catch up on.
    async since(cursor) {
      return { entries: [], cursor: cursor === null ? seq : cursor }
    },

    async cursorNow() {
      return seq
    },

    async presence(users) {
      mine = users
    },

    async roster() {
      return mine
    },

    async dispose() {},
  }
}

/* ------------------------------------------------------------------ *
 * The shared lobby — Redis, several instances
 * ------------------------------------------------------------------ */

function sharedLobby({ instanceId, historyMax }) {
  const parse = (raw) => {
    try {
      return typeof raw === 'string' ? JSON.parse(raw) : raw
    } catch {
      return null
    }
  }

  return {
    shared: true,

    /**
     * The sequence number comes from Redis rather than a clock: two
     * instances posting in the same millisecond would otherwise share a
     * score, and a cursor could step over one of them.
     */
    async publish(entry) {
      const seq = Number(await command('INCR', KEY.seq))
      const stamped = { ...entry, seq, origin: instanceId }

      await pipeline([
        ['ZADD', KEY.log, String(seq), JSON.stringify(stamped)],
        // Keep the tail only. Everyone reads history from here, so an
        // unbounded log would be paid for on every join.
        ['ZREMRANGEBYRANK', KEY.log, '0', String(-historyMax - 1)],
      ])

      return stamped
    },

    async recent(limit) {
      const rows = await command('ZRANGE', KEY.log, String(-limit), '-1')
      return (rows ?? []).map(parse).filter(Boolean)
    },

    /**
     * Everything written after `cursor`. A null cursor means "start from
     * now" — a joining instance replays history through recent(), and
     * must not also relay it as if it were live.
     */
    async since(cursor) {
      if (cursor === null) {
        const seq = Number((await command('GET', KEY.seq)) ?? 0)
        return { entries: [], cursor: seq }
      }

      const rows = await command('ZRANGE', KEY.log, `(${cursor}`, '+inf', 'BYSCORE')
      const entries = (rows ?? []).map(parse).filter(Boolean)
      const last = entries.at(-1)

      return { entries, cursor: last ? last.seq : cursor }
    },

    async cursorNow() {
      return Number((await command('GET', KEY.seq)) ?? 0)
    },

    async presence(users) {
      await pipeline([
        ['SADD', KEY.instances, instanceId],
        [
          'SET',
          KEY.presence(instanceId),
          JSON.stringify(users),
          'EX',
          String(PRESENCE_TTL_S),
        ],
      ])
    },

    /**
     * Every instance's slice, merged. An instance that stopped writing
     * has let its presence key expire; its id is swept out of the set
     * here rather than by anything having to shut down cleanly, which a
     * function never gets to do.
     */
    async roster() {
      const ids = (await command('SMEMBERS', KEY.instances)) ?? []
      if (ids.length === 0) return []

      const values = await command('MGET', ...ids.map(KEY.presence))
      const users = []
      const dead = []

      ids.forEach((id, i) => {
        const slice = parse(values?.[i])
        if (Array.isArray(slice)) users.push(...slice)
        else dead.push(id)
      })

      if (dead.length > 0) {
        await command('SREM', KEY.instances, ...dead).catch(() => {})
      }

      return users
    },

    async dispose() {
      await pipeline([
        ['DEL', KEY.presence(instanceId)],
        ['SREM', KEY.instances, instanceId],
      ]).catch(() => {})
    },
  }
}

export function createLobby({ instanceId, historyMax = 60 } = {}) {
  return SHARED
    ? sharedLobby({ instanceId, historyMax })
    : localLobby({ instanceId, historyMax })
}
