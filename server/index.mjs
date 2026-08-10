/* ------------------------------------------------------------------ *
 * Desktop back end
 *
 * Two jobs, both of which the browser cannot do on its own:
 *
 *  1. /api/pump/*  — proxies pump.fun. Their API answers 403 to any
 *     request carrying a browser Origin, and the site itself sets
 *     `frame-ancestors 'self'`, so neither fetch() nor an iframe works
 *     from the page. A server-side hop is the only route to live data.
 *
 *  2. /ws          — the ICQ chat relay. Everyone on the desktop shares
 *     one lobby; the server owns nicknames, presence and history.
 *
 * No database, no auth: history lives in memory and is deliberately
 * short-lived.
 * ------------------------------------------------------------------ */

import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { allowImage, isAllowedImage, thumbnail } from './images.mjs'
import { POLL_MS, SHARED as LOBBY_SHARED, createLobby } from './lobby.mjs'
import {
  getLive,
  liveStatus,
  setSolUsdFromRest,
  startPumpLive,
} from './pumplive.mjs'
/* ------------------------------------------------------------------ *
 * Prizes, when they are switched on
 *
 * PRIZES_ENABLED gates the whole prize side: rounds, scores, wallets and
 * the payout queue. Off by default, so the desktop can go live before
 * the token exists — the games, the pump.fun browser and chat do not
 * need any of it.
 *
 * The import has to be dynamic rather than merely unused. leaderboard.mjs
 * reaches db.mjs, which opens a SQLite file at import time; on a
 * read-only filesystem that throws before a single request is served.
 * ------------------------------------------------------------------ */

export const PRIZES_ENABLED = process.env.PRIZES_ENABLED === 'true'

const prizes = PRIZES_ENABLED ? await import('./leaderboard.mjs') : null
const payouts = PRIZES_ENABLED ? await import('./payouts.mjs') : null

/** Null when prizes are off — the browser hides the board on null. */
const leaderboardState = async () => (prizes ? prizes.state() : null)

// Vercel serves the built site from its CDN and gives the function a
// read-only filesystem, so the static branch below is skipped there.
const SERVE_STATIC = !process.env.VERCEL

/*
 * Whether this process holds a socket open to pumpportal. See the live
 * feed section at the foot of this file for why that is off by default
 * on Vercel. PUMP_LIVE overrides the guess in either direction, because
 * "can a function keep this up" is a judgement about a deployment and
 * not something this file can actually know.
 */
const PUMP_LIVE = process.env.PUMP_LIVE
  ? process.env.PUMP_LIVE === 'true'
  : !process.env.VERCEL

const PORT = Number(process.env.PORT ?? 8787)
const PUMP_API = 'https://frontend-api-v3.pump.fun'

// pump.fun rejects requests that look like they came from a browser tab,
// so present as a plain desktop client and send no Origin.
const UPSTREAM_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  accept: 'application/json',
}

/* ------------------------------------------------------------------ *
 * pump.fun proxy
 * ------------------------------------------------------------------ */

const PAGE = 70 // the upstream hard cap per request
const CACHE_MS = 8_000
const cache = new Map()

const SORTS = {
  new: { sort: 'created_timestamp', order: 'DESC' },
  top: { sort: 'market_cap', order: 'DESC' },
  active: { sort: 'last_trade_timestamp', order: 'DESC' },
}

async function fetchPage(sortKey, offset) {
  const s = SORTS[sortKey] ?? SORTS.new
  const url =
    `${PUMP_API}/coins?offset=${offset}&limit=${PAGE}` +
    `&sort=${s.sort}&order=${s.order}&includeNsfw=false`

  const res = await fetch(url, { headers: UPSTREAM_HEADERS })
  if (!res.ok) throw new Error(`pump.fun responded ${res.status}`)
  const body = await res.json()
  return Array.isArray(body) ? body : []
}

/** The upstream ignores its own searchTerm param, so paginate and filter here. */
async function getCoins({ sort, query, pages }) {
  const key = `${sort}:${pages}`
  const hit = cache.get(key)
  const now = Date.now()

  let raw
  if (hit && now - hit.at < CACHE_MS) {
    raw = hit.data
  } else {
    const batches = await Promise.all(
      Array.from({ length: pages }, (_, i) => fetchPage(sort, i * PAGE).catch(() => [])),
    )
    raw = batches.flat()
    cache.set(key, { at: now, data: raw })
  }

  // The REST payload carries both SOL and USD caps, which is where the
  // live feed gets its conversion rate from.
  setSolUsdFromRest(raw)

  const seen = new Set()
  let coins = []
  for (const c of raw) {
    if (!c?.mint || seen.has(c.mint)) continue
    seen.add(c.mint)
    if (c.image_uri) allowImage(c.image_uri)
    coins.push({
      mint: c.mint,
      name: c.name ?? '',
      symbol: c.symbol ?? '',
      description: (c.description ?? '').slice(0, 240),
      image: c.image_uri ?? null,
      marketCap: c.usd_market_cap ?? null,
      athMarketCap: c.ath_market_cap ?? null,
      created: c.created_timestamp ?? null,
      lastTrade: c.last_trade_timestamp ?? null,
      replies: c.reply_count ?? 0,
      twitter: c.twitter ?? null,
      website: c.website ?? null,
      complete: Boolean(c.complete),
      creator: c.creator ?? null,
    })
  }

  const q = (query ?? '').trim().toLowerCase()
  if (q) {
    coins = coins.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q) ||
        c.mint.toLowerCase().startsWith(q) ||
        c.description.toLowerCase().includes(q),
    )
  }

  return coins
}

/* ------------------------------------------------------------------ *
 * Static files
 *
 * In development Vite serves the app and proxies /api and /ws here. In
 * production this server serves the built output too, so the page, the
 * proxy and the socket all share one origin and one process.
 * ------------------------------------------------------------------ */

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

async function serveStatic(req, res, pathname) {
  // normalize() collapses any ../ before we join, so requests cannot
  // escape dist/.
  const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '')
  let file = join(DIST, rel)
  if (!file.startsWith(DIST + sep) && file !== DIST) return false

  let info = await stat(file).catch(() => null)
  if (info?.isDirectory()) {
    file = join(file, 'index.html')
    info = await stat(file).catch(() => null)
  }
  if (!info?.isFile()) {
    // Single-page app: unknown paths fall back to the shell.
    file = join(DIST, 'index.html')
    info = await stat(file).catch(() => null)
    if (!info?.isFile()) return false
  }

  const ext = extname(file).toLowerCase()
  const immutable = file.includes(`${sep}assets${sep}`)
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': immutable
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  })
  createReadStream(file).pipe(res)
  return true
}

function json(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  })
  res.end(body)
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)

  if (url.pathname === '/api/health') {
    return json(res, 200, { ok: true, clients: clients.size })
  }

  // The socket pushes this live; the endpoint exists for anything that
  // wants a snapshot without opening one.
  if (url.pathname === '/api/leaderboard') {
    if (!PRIZES_ENABLED) return json(res, 200, { enabled: false })
    try {
      return json(res, 200, await leaderboardState())
    } catch (err) {
      return json(res, 503, { error: String(err instanceof Error ? err.message : err) })
    }
  }

  if (url.pathname === '/api/payouts') {
    if (!PRIZES_ENABLED) return json(res, 200, { enabled: false })
    return json(res, 200, payouts.payoutStatus())
  }

  if (url.pathname === '/api/pump/coins') {
    const sort = url.searchParams.get('sort') ?? 'new'
    const query = url.searchParams.get('q') ?? ''
    // Searching needs a wider net than plain browsing does.
    const pages = query.trim() ? 4 : 1
    try {
      const coins = await getCoins({ sort, query, pages })
      // On the "newest" board, anything the socket has seen since the last
      // upstream poll belongs at the top. Merge by mint so a coin that has
      // since appeared in the REST feed is not listed twice.
      let merged = coins
      if (sort === 'new' && !query.trim()) {
        const known = new Set(coins.map((c) => c.mint))
        merged = [...getLive().filter((c) => !known.has(c.mint)), ...coins]
      }
      return json(res, 200, { coins: merged.slice(0, 120), sort, query, live: liveStatus() })
    } catch (err) {
      return json(res, 502, { error: String(err instanceof Error ? err.message : err) })
    }
  }

  if (url.pathname === '/api/pump/img') {
    const target = url.searchParams.get('u') ?? ''
    if (!isAllowedImage(target)) {
      // Not a URL this server has seen in a feed — refuse rather than fetch.
      return json(res, 403, { error: 'image not from a known coin' })
    }
    try {
      const { body, type } = await thumbnail(target)
      res.writeHead(200, {
        'content-type': type,
        'content-length': body.length,
        'cache-control': 'public, max-age=86400, immutable',
        'access-control-allow-origin': '*',
      })
      return res.end(body)
    } catch {
      return json(res, 502, { error: 'image unavailable' })
    }
  }

  if (url.pathname === '/api/pump/coin') {
    const mint = url.searchParams.get('mint') ?? ''
    if (!/^[A-Za-z0-9]{32,48}$/.test(mint)) return json(res, 400, { error: 'bad mint' })
    try {
      const r = await fetch(`${PUMP_API}/coins/${mint}`, { headers: UPSTREAM_HEADERS })
      if (!r.ok) return json(res, r.status, { error: `upstream ${r.status}` })
      return json(res, 200, await r.json())
    } catch (err) {
      return json(res, 502, { error: String(err instanceof Error ? err.message : err) })
    }
  }

  if (url.pathname.startsWith('/api/')) {
    return json(res, 404, { error: 'not found' })
  }

  // Anything else is the built site, when this process is the one serving it.
  if (SERVE_STATIC && (req.method === 'GET' || req.method === 'HEAD')) {
    const served = await serveStatic(req, res, url.pathname).catch(() => false)
    if (served) return
  }

  json(res, 404, { error: 'not found' })
})

/* ------------------------------------------------------------------ *
 * Chat
 * ------------------------------------------------------------------ */

const wss = new WebSocketServer({ server, path: '/ws' })

/** ws -> { id, nick, lastSaid } */
const clients = new Map()
const HISTORY_MAX = 60
const MAX_TEXT = 400
const MIN_GAP_MS = 350

/*
 * Who this process is. Client ids are only unique within an instance —
 * every one of them starts counting at 1 — so the id the browser sees
 * is prefixed with this. Two people on two instances then cannot look
 * like the same person to a third.
 */
const INSTANCE_ID = randomUUID().slice(0, 8)
const lobby = createLobby({ instanceId: INSTANCE_ID, historyMax: HISTORY_MAX })

let nextId = 1

/** Everyone on the *other* instances, refreshed by the poller below. */
let remoteUsers = []

/** Where this instance has read up to in the shared log. */
let cursor = null

/** Strips control characters and collapses runaway whitespace. */
function clean(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function uniqueNick(wanted) {
  const base = clean(wanted, 20) || 'Guest'
  // Checked against the whole lobby, not just this instance — otherwise
  // two instances would each happily hand out the same name.
  const taken = new Set(roster().map((u) => u.nick.toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base}${n}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return `${base}${Date.now() % 1000}`
}

/** This instance's clients, in the shape the browser and Redis both take. */
function localUsers() {
  return [...clients.values()].map((c) => ({ id: c.id, nick: c.nick }))
}

function roster() {
  const seen = new Set()
  const all = []
  for (const user of [...localUsers(), ...remoteUsers]) {
    if (seen.has(user.id)) continue
    seen.add(user.id)
    all.push(user)
  }
  return all.sort((a, b) => a.nick.localeCompare(b.nick))
}

function broadcast(payload, except) {
  const data = JSON.stringify(payload)
  for (const ws of clients.keys()) {
    if (ws === except) continue
    if (ws.readyState === ws.OPEN) ws.send(data)
  }
}

/**
 * Writes an entry to the lobby and shows it to this instance's clients
 * straight away. The poller relays it to the others, and skips what this
 * instance wrote so nobody sees it twice.
 *
 * Reaching the lobby can fail. A chat message that did not reach Redis
 * is still worth showing to the people already here, so the send happens
 * either way and the failure is only logged.
 */
async function record(entry, { except } = {}) {
  try {
    await lobby.publish(entry)
  } catch (err) {
    console.error('[lobby] could not publish an entry:', err)
  }
  broadcast(entry, except)
}

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload))
}

wss.on('connection', (ws) => {
  let joined = false

  ws.on('message', async (raw) => {
    let msg
    try {
      msg = JSON.parse(String(raw))
    } catch {
      return
    }
    if (typeof msg !== 'object' || msg === null) return

    if (msg.type === 'hello') {
      if (joined) return
      // Set before the first await, so a second hello arriving while the
      // database is being read still finds this one in progress.
      joined = true
      const nick = uniqueNick(msg.nick)
      const playerId = typeof msg.playerId === 'string' ? msg.playerId : null
      const me = { id: `${INSTANCE_ID}-${nextId++}`, nick, playerId, lastSaid: 0 }
      clients.set(ws, me)

      // The same identity backs chat and the leaderboard — but with
      // prizes off there is no database to record a player in.
      //
      // Chat does not depend on that database being reachable either. If
      // Postgres is down the desktop still gets a working lobby, just no
      // board, rather than no chat at all.
      let player = null
      let board = null
      if (PRIZES_ENABLED) {
        try {
          if (playerId) player = await prizes.identify({ playerId, nick })
          board = await leaderboardState()
        } catch (err) {
          console.error('[leaderboard] unavailable for a joining client:', err)
        }
      }

      // A lobby that cannot be read is still a lobby worth joining, so
      // an empty backlog is better here than a failed connection.
      let history = []
      try {
        history = await lobby.recent(HISTORY_MAX)

        // Anchor the relay to where history ended, the first time anyone
        // joins this instance. Taking "now" instead would drop whatever
        // landed between the two reads; anchoring here means the poll
        // picks up exactly what the backlog did not already contain.
        if (cursor === null) cursor = history.at(-1)?.seq ?? (await lobby.cursorNow())
      } catch (err) {
        console.error('[lobby] could not read history for a joining client:', err)
      }

      history = history.map(({ seq, origin, ...entry }) => entry)

      send(ws, {
        type: 'welcome',
        prizes: PRIZES_ENABLED,
        // Whether new mints will arrive over this socket, or whether the
        // browser's own poll is the only thing keeping the board fresh.
        pumpFeed: PUMP_LIVE ? 'socket' : 'poll',
        you: { id: me.id, nick, playerId, wallet: player?.wallet ?? null },
        users: roster(),
        history,
        leaderboard: board,
      })

      const entry = { type: 'system', text: `${nick} has joined the chat.`, ts: Date.now() }
      await record(entry, { except: ws })
      broadcast({ type: 'users', users: roster() })
      await announcePresence()
      return
    }

    const me = clients.get(ws)
    if (!me) return

    if (msg.type === 'say') {
      const text = clean(msg.text, MAX_TEXT)
      if (!text) return
      const now = Date.now()
      if (now - me.lastSaid < MIN_GAP_MS) return
      me.lastSaid = now

      const entry = { type: 'msg', id: me.id, nick: me.nick, text, ts: now }
      await record(entry)
      return
    }

    // Both of these are answered even when prizes are off, so the browser
    // gets a definite "no" rather than a request that never comes back.
    if (msg.type === 'score') {
      if (!PRIZES_ENABLED) {
        send(ws, { type: 'scoreResult', ok: false, error: 'prizes are not running', mode: msg.mode })
        return
      }
      try {
        const result = await prizes.submitScore({
          playerId: me.playerId,
          nick: me.nick,
          mode: msg.mode,
          seconds: msg.seconds,
        })
        send(ws, { type: 'scoreResult', ...result, mode: msg.mode })
      } catch (err) {
        console.error('[leaderboard] score submission failed:', err)
        send(ws, {
          type: 'scoreResult',
          ok: false,
          error: 'the scoreboard is unavailable',
          mode: msg.mode,
        })
      }
      return
    }

    if (msg.type === 'wallet') {
      if (!PRIZES_ENABLED) {
        send(ws, { type: 'walletResult', ok: false, error: 'prizes are not running' })
        return
      }
      try {
        const result = await prizes.setWallet({
          playerId: me.playerId,
          nick: me.nick,
          wallet: msg.wallet,
        })
        send(ws, { type: 'walletResult', ...result })
      } catch (err) {
        console.error('[leaderboard] wallet update failed:', err)
        send(ws, { type: 'walletResult', ok: false, error: 'the scoreboard is unavailable' })
      }
      return
    }

    if (msg.type === 'nick') {
      const wanted = uniqueNick(msg.nick)
      if (wanted === me.nick) return
      const entry = {
        type: 'system',
        text: `${me.nick} is now known as ${wanted}.`,
        ts: Date.now(),
      }
      me.nick = wanted
      await record(entry)
      broadcast({ type: 'users', users: roster() })
      send(ws, { type: 'you', you: { id: me.id, nick: me.nick } })
      await announcePresence()
    }
  })

  ws.on('close', async () => {
    const me = clients.get(ws)
    clients.delete(ws)
    if (!me) return
    const entry = { type: 'system', text: `${me.nick} has left the chat.`, ts: Date.now() }
    await record(entry)
    broadcast({ type: 'users', users: roster() })
    await announcePresence()
  })

  ws.on('error', () => ws.close())
})

// Drop half-open sockets so the roster does not fill with ghosts.
const heartbeat = setInterval(() => {
  for (const ws of clients.keys()) {
    if (ws.readyState !== ws.OPEN) {
      clients.delete(ws)
      continue
    }
    ws.ping()
  }
}, 30_000)

wss.on('close', () => clearInterval(heartbeat))

/* ------------------------------------------------------------------ *
 * Keeping instances in step
 *
 * Only relevant when the lobby is shared. On one process the poll finds
 * nothing and the presence write goes to a local variable, so the loop
 * below costs a timer and nothing else.
 * ------------------------------------------------------------------ */

async function announcePresence() {
  try {
    await lobby.presence(localUsers())
  } catch (err) {
    console.error('[lobby] could not publish presence:', err)
  }
}

let polling = false

/**
 * Relays what the other instances wrote, and notices who they have.
 *
 * Runs only while somebody is connected here: an instance with no
 * clients has nobody to relay to, and an idle deployment should not be
 * spending a Redis command a second to discover that.
 */
async function pollLobby() {
  if (polling || clients.size === 0) return
  polling = true
  try {
    const { entries, cursor: next } = await lobby.since(cursor)
    cursor = next

    for (const entry of entries) {
      // Written here, so the people here have already seen it.
      if (entry.origin === INSTANCE_ID) continue
      const { seq, origin, ...payload } = entry
      broadcast(payload)
    }

    const before = remoteUsers
    remoteUsers = (await lobby.roster()).filter((u) => !u.id.startsWith(`${INSTANCE_ID}-`))

    // Only worth telling the browsers when it actually changed.
    const changed =
      before.length !== remoteUsers.length ||
      before.some((u, i) => u.id !== remoteUsers[i]?.id || u.nick !== remoteUsers[i]?.nick)
    if (changed) broadcast({ type: 'users', users: roster() })
  } catch (err) {
    console.error('[lobby] poll failed:', err)
  } finally {
    polling = false
  }
}

if (LOBBY_SHARED) {
  setInterval(pollLobby, POLL_MS)
  // Presence expires, so it has to be renewed well inside its own TTL.
  setInterval(() => {
    if (clients.size > 0) announcePresence()
  }, 15_000)
}

if (PRIZES_ENABLED) {
  // Leaderboard changes reach every open desktop over the same socket.
  prizes.onChange((payload) => broadcast(payload))
  prizes.startScheduler()

  // The CLI approves and pays in its own process, writing to the same
  // database. Re-broadcast on a slow beat so open desktops see a prize
  // change from "awaiting" to "sent" without a refresh.
  //
  // Skipped when nobody is listening: this is a database read every 15
  // seconds, and on Neon an idle project is one that can scale to zero.
  setInterval(async () => {
    if (clients.size === 0) return
    try {
      broadcast({ type: 'leaderboard', state: await leaderboardState() })
    } catch (err) {
      console.error('[leaderboard] periodic refresh failed:', err)
    }
  }, 15_000)
}

/* ------------------------------------------------------------------ *
 * The live mint feed
 *
 * A socket held open to pumpportal, which is a thing a long-lived
 * process can do and a Vercel function cannot: instances are frozen
 * between requests and replaced without notice, so the connection would
 * churn rather than stay up, and only the instance holding it could push
 * anything anyway.
 *
 * Off there, then. The browser keeps polling /api/pump/coins on its own
 * and the proxy behind it is live either way, so the board still fills
 * and stays current — what is lost is the green NEW outline on a coin
 * that landed seconds ago. That is the whole cost, and it is worth more
 * than a socket that reconnects in a loop.
 * ------------------------------------------------------------------ */

if (PUMP_LIVE) {
  // New mints are pushed straight through to every open browser window.
  startPumpLive((coins) => broadcast({ type: 'pumpLive', coins }))
}

/*
 * Vercel imports this module and drives the server itself, so listening
 * is conditional. Everywhere else — `npm start`, `npm run dev:api` — this
 * is still the process that owns the port.
 */
if (!process.env.VERCEL) {
  server.listen(PORT, () => {
    console.log(`desktop server on http://localhost:${PORT}`)
    console.log(`  GET  /api/pump/coins?sort=new|top|active&q=`)
    console.log(`  WS   /ws`)

    if (!PRIZES_ENABLED) {
      console.log('  prizes: off (PRIZES_ENABLED is not "true")')
      console.log('  no database is opened and no score or wallet is recorded.')
      return
    }

    const status = payouts.payoutStatus()
    console.log(`  GET  /api/leaderboard`)
    console.log(`  modes: ${prizes.MODES.join(', ')}`)
    console.log(`  prizes: ${status.symbol} ${JSON.stringify(status.amounts)}`)
    console.log(
      status.configured
        ? `  mint: ${status.mint}`
        : `  mint: not set${status.missing.length ? ` (missing ${status.missing.join(', ')})` : ''}`,
    )
    // Worth saying on every boot: this process cannot sign anything.
    console.log('  payouts are operator-approved — this server holds no key and sends nothing.')
    console.log('  review and pay with: node tools/treasury.mjs prizes')
  })
}

export default server
