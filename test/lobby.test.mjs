/* ------------------------------------------------------------------ *
 * Lobby tests
 *
 * The shared lobby is the part that only misbehaves with more than one
 * server running, which is exactly the case that is awkward to reach by
 * hand. So Redis is a small in-process fake speaking the Upstash REST
 * protocol, and two lobbies are pointed at it — the same arrangement two
 * Vercel instances are in.
 *
 * The fake implements only the handful of commands lobby.mjs sends. It
 * is here to test the relay, not to be a Redis.
 * ------------------------------------------------------------------ */

import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

/* ------------------------------------------------------------------ *
 * A very small Redis
 * ------------------------------------------------------------------ */

function fakeRedis() {
  /** key -> string */
  const strings = new Map()
  /** key -> Set of members */
  const sets = new Map()
  /** key -> [{ score, member }] kept sorted by score */
  const zsets = new Map()
  const expiries = new Map()

  const alive = (key) => {
    const at = expiries.get(key)
    if (at !== undefined && Date.now() > at) {
      strings.delete(key)
      expiries.delete(key)
      return false
    }
    return true
  }

  function run([name, ...args]) {
    const cmd = String(name).toUpperCase()

    if (cmd === 'INCR') {
      const next = Number(strings.get(args[0]) ?? 0) + 1
      strings.set(args[0], String(next))
      return next
    }

    if (cmd === 'GET') return alive(args[0]) ? (strings.get(args[0]) ?? null) : null

    if (cmd === 'SET') {
      const [key, value, ...rest] = args
      strings.set(key, value)
      const ex = rest.findIndex((a) => String(a).toUpperCase() === 'EX')
      if (ex !== -1) expiries.set(key, Date.now() + Number(rest[ex + 1]) * 1000)
      return 'OK'
    }

    if (cmd === 'DEL') {
      strings.delete(args[0])
      return 1
    }

    if (cmd === 'MGET') return args.map((k) => (alive(k) ? (strings.get(k) ?? null) : null))

    if (cmd === 'SADD') {
      const set = sets.get(args[0]) ?? new Set()
      for (const m of args.slice(1)) set.add(m)
      sets.set(args[0], set)
      return set.size
    }

    if (cmd === 'SREM') {
      const set = sets.get(args[0])
      for (const m of args.slice(1)) set?.delete(m)
      return 1
    }

    if (cmd === 'SMEMBERS') return [...(sets.get(args[0]) ?? [])]

    if (cmd === 'ZADD') {
      const [key, score, member] = args
      const rows = zsets.get(key) ?? []
      rows.push({ score: Number(score), member })
      rows.sort((a, b) => a.score - b.score)
      zsets.set(key, rows)
      return 1
    }

    if (cmd === 'ZREMRANGEBYRANK') {
      const [key, start, stop] = args
      const rows = zsets.get(key) ?? []
      const from = Number(start)
      const to = Number(stop)
      if (to < 0 && rows.length + to < from) return 0
      const removed = rows.splice(from, (to < 0 ? rows.length + to : to) - from + 1)
      zsets.set(key, rows)
      return removed.length
    }

    if (cmd === 'ZRANGE') {
      const [key, start, stop, by] = args
      const rows = zsets.get(key) ?? []

      if (String(by ?? '').toUpperCase() === 'BYSCORE') {
        const exclusive = String(start).startsWith('(')
        const min = Number(String(start).replace('(', ''))
        const max = String(stop) === '+inf' ? Infinity : Number(stop)
        return rows
          .filter((r) => (exclusive ? r.score > min : r.score >= min) && r.score <= max)
          .map((r) => r.member)
      }

      const from = Number(start) < 0 ? Math.max(0, rows.length + Number(start)) : Number(start)
      const to = Number(stop) < 0 ? rows.length + Number(stop) : Number(stop)
      return rows.slice(from, to + 1).map((r) => r.member)
    }

    throw new Error(`the fake does not implement ${cmd}`)
  }

  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      let out
      try {
        out = JSON.parse(body).map((c) => ({ result: run(c) }))
      } catch (err) {
        out = [{ error: String(err instanceof Error ? err.message : err) }]
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(out))
    })
  })

  const reset = () => {
    strings.clear()
    sets.clear()
    zsets.clear()
    expiries.clear()
  }

  return { server, strings, sets, zsets, reset }
}

/* ------------------------------------------------------------------ *
 * Two instances, one lobby
 * ------------------------------------------------------------------ */

const redis = fakeRedis()
let createLobby

before(async () => {
  await new Promise((r) => redis.server.listen(0, '127.0.0.1', r))
  const { port } = redis.server.address()

  // Read at import time, so they have to be set before the module loads.
  process.env.KV_REST_API_URL = `http://127.0.0.1:${port}`
  process.env.KV_REST_API_TOKEN = 'test-token'
  ;({ createLobby } = await import('../server/lobby.mjs'))
})

after(() => redis.server.close())

describe('a lobby shared between two instances', () => {
  // Each test gets an empty Redis. Presence keys in particular outlive a
  // test, and a roster assertion would otherwise be reading the leavings
  // of every instance that ran before it.
  beforeEach(() => redis.reset())

  it('relays what the other instance wrote, and not its own', async () => {
    const a = createLobby({ instanceId: 'aaa', historyMax: 60 })
    const b = createLobby({ instanceId: 'bbb', historyMax: 60 })

    assert.equal(a.shared, true, 'the lobby did not pick up the REST credentials')

    // Both start from now, as an instance with no clients does.
    let cursorA = await a.cursorNow()
    let cursorB = await b.cursorNow()

    await a.publish({ type: 'msg', id: 'aaa-1', nick: 'alice', text: 'hello', ts: 1 })

    const seenByB = await b.since(cursorB)
    cursorB = seenByB.cursor
    assert.equal(seenByB.entries.length, 1, 'the other instance never saw the message')
    assert.equal(seenByB.entries[0].text, 'hello')
    assert.equal(seenByB.entries[0].origin, 'aaa', 'the entry did not say who wrote it')

    // A's own poll must find it too, so that it can skip it by origin —
    // that is what stops the sender's own clients seeing it twice.
    const seenByA = await a.since(cursorA)
    cursorA = seenByA.cursor
    assert.equal(seenByA.entries.length, 1)
    assert.equal(seenByA.entries[0].origin, 'aaa')

    // Nothing new since: a second poll must be empty, not a repeat.
    assert.deepEqual((await b.since(cursorB)).entries, [], 'the poll repeated itself')
  })

  it('keeps the log in the order it was written, across instances', async () => {
    const a = createLobby({ instanceId: 'ord-a', historyMax: 60 })
    const b = createLobby({ instanceId: 'ord-b', historyMax: 60 })
    const cursor = await a.cursorNow()

    for (let i = 0; i < 6; i++) {
      await (i % 2 === 0 ? a : b).publish({ type: 'msg', text: `m${i}`, ts: i })
    }

    const { entries } = await a.since(cursor)
    assert.deepEqual(
      entries.map((e) => e.text),
      ['m0', 'm1', 'm2', 'm3', 'm4', 'm5'],
    )
  })

  it('trims history to the cap rather than growing without bound', async () => {
    const a = createLobby({ instanceId: 'trim', historyMax: 5 })
    for (let i = 0; i < 12; i++) await a.publish({ type: 'msg', text: `t${i}`, ts: i })

    const recent = await a.recent(60)
    assert.equal(recent.length, 5, `kept ${recent.length} entries for a cap of 5`)
    assert.equal(recent.at(-1).text, 't11', 'the newest entry was trimmed away')
  })

  it('merges the roster from every instance', async () => {
    const a = createLobby({ instanceId: 'ros-a', historyMax: 60 })
    const b = createLobby({ instanceId: 'ros-b', historyMax: 60 })

    await a.presence([{ id: 'ros-a-1', nick: 'alice' }])
    await b.presence([{ id: 'ros-b-1', nick: 'bob' }])

    const nicks = (await a.roster()).map((u) => u.nick).sort()
    assert.deepEqual(nicks, ['alice', 'bob'], 'an instance could not see the other one')
  })

  it('forgets an instance whose presence expired', async () => {
    const a = createLobby({ instanceId: 'gone-a', historyMax: 60 })
    const b = createLobby({ instanceId: 'gone-b', historyMax: 60 })

    await a.presence([{ id: 'gone-a-1', nick: 'ghost' }])
    await b.presence([{ id: 'gone-b-1', nick: 'bob' }])

    // What an instance that was frozen and never came back looks like.
    redis.strings.delete('lobby:presence:gone-a')

    const nicks = (await b.roster()).map((u) => u.nick)
    assert.deepEqual(nicks, ['bob'], 'a dead instance stayed in the roster')

    // And it was swept out of the instance set, not merely skipped.
    assert.ok(
      !redis.sets.get('lobby:instances')?.has('gone-a'),
      'the dead instance was left in the set to be looked up forever',
    )
  })

  it('leaves cleanly when it gets the chance', async () => {
    const a = createLobby({ instanceId: 'bye', historyMax: 60 })
    await a.presence([{ id: 'bye-1', nick: 'alice' }])
    await a.dispose()

    assert.ok(!redis.sets.get('lobby:instances')?.has('bye'))
    assert.equal(redis.strings.get('lobby:presence:bye'), undefined)
  })
})

/* ------------------------------------------------------------------ *
 * The single-process default
 * ------------------------------------------------------------------ */

describe('a lobby with nowhere to share to', () => {
  it('keeps its own history and never claims to be shared', async () => {
    // Imported separately with the credentials removed, since SHARED is
    // decided once at import.
    const url = process.env.KV_REST_API_URL
    delete process.env.KV_REST_API_URL
    const fresh = await import(`../server/lobby.mjs?local=${Date.now()}`)
    process.env.KV_REST_API_URL = url

    const solo = fresh.createLobby({ instanceId: 'solo', historyMax: 3 })
    assert.equal(solo.shared, false)
    assert.equal(fresh.SHARED, false)

    for (let i = 0; i < 5; i++) await solo.publish({ type: 'msg', text: `s${i}`, ts: i })

    const recent = await solo.recent(60)
    assert.equal(recent.length, 3, 'the local history ignored its cap')
    assert.equal(recent.at(-1).text, 's4')

    // Nobody else is writing, so there is never anything to relay.
    assert.deepEqual((await solo.since(0)).entries, [])
  })
})
