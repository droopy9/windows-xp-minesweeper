/* ------------------------------------------------------------------ *
 * Live pump.fun feed
 *
 * The REST proxy can only poll. This holds a socket open to
 * pumpportal.fun's public relay and forwards new mints to the desktop as
 * they land, so the "Newly created" board fills in real time.
 *
 * The relay sends the same mint more than once, so everything is keyed
 * by mint. Coin art and descriptions live behind the token's metadata
 * URI, which is fetched lazily and cached — never on the hot path of a
 * socket message.
 * ------------------------------------------------------------------ */

import WebSocket from 'ws'
import { allowImage, UPSTREAM_UA } from './images.mjs'

const UPSTREAM = process.env.PUMP_WS_URL ?? 'wss://pumpportal.fun/api/data'
const BUFFER_MAX = 60
const FLUSH_MS = 900
const METADATA_CONCURRENCY = 4

/** mint -> coin, newest first on read. */
const live = new Map()
const metadataCache = new Map()

let socket = null
let attempt = 0
let closed = false
let flushTimer = null
let pending = new Map()
let emit = () => {}

/**
 * pump.fun quotes market caps in SOL. Rather than take on a price feed,
 * we derive the rate from the REST payload, which carries both numbers
 * for the same coin.
 */
let solUsd = 0

export function setSolUsdFromRest(coins) {
  const ratios = []
  for (const c of coins) {
    const sol = Number(c.market_cap)
    const usd = Number(c.usd_market_cap)
    if (sol > 0 && usd > 0) ratios.push(usd / sol)
  }
  if (ratios.length < 3) return
  ratios.sort((a, b) => a - b)
  const median = ratios[Math.floor(ratios.length / 2)]
  if (median > 0 && Number.isFinite(median)) solUsd = median
}

export function getSolUsd() {
  return solUsd
}

/* ------------------------------------------------------------------ *
 * Metadata
 * ------------------------------------------------------------------ */

let inFlight = 0
const queue = []

function pump() {
  while (inFlight < METADATA_CONCURRENCY && queue.length > 0) {
    const job = queue.shift()
    if (job) job()
  }
}

/** Resolves { image, description } for a token URI, once. */
function metadata(uri) {
  if (!uri || !/^https?:\/\//.test(uri)) return Promise.resolve(null)
  const cached = metadataCache.get(uri)
  if (cached) return cached

  const promise = new Promise((resolve) => {
    queue.push(async () => {
      inFlight++
      try {
        const res = await fetch(uri, {
          headers: { 'user-agent': UPSTREAM_UA, accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        })
        if (!res.ok) throw new Error(String(res.status))
        const body = await res.json()
        const image = typeof body?.image === 'string' ? body.image : null
        if (image) allowImage(image)
        resolve({
          image,
          description: typeof body?.description === 'string' ? body.description : '',
        })
      } catch {
        resolve(null)
      } finally {
        inFlight--
        pump()
      }
    })
    pump()
  })

  metadataCache.set(uri, promise)
  if (metadataCache.size > 400) {
    const oldest = metadataCache.keys().next().value
    if (oldest !== undefined) metadataCache.delete(oldest)
  }
  return promise
}

/* ------------------------------------------------------------------ *
 * Shape
 * ------------------------------------------------------------------ */

function toCoin(event) {
  const marketCapSol = Number(event.marketCapSol) || 0
  return {
    mint: String(event.mint),
    name: String(event.name ?? ''),
    symbol: String(event.symbol ?? ''),
    description: '',
    image: null,
    marketCap: solUsd > 0 ? marketCapSol * solUsd : null,
    marketCapSol,
    athMarketCap: null,
    created: Date.now(),
    lastTrade: Date.now(),
    replies: 0,
    twitter: null,
    website: null,
    complete: false,
    creator: event.traderPublicKey ? String(event.traderPublicKey) : null,
    live: true,
  }
}

/** Newest first, capped. */
export function getLive(limit = BUFFER_MAX) {
  return [...live.values()].reverse().slice(0, limit)
}

/* ------------------------------------------------------------------ *
 * Socket
 * ------------------------------------------------------------------ */

function scheduleFlush() {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    if (pending.size === 0) return
    const batch = [...pending.values()]
    pending = new Map()
    emit(batch)
  }, FLUSH_MS)
}

function handle(event) {
  if (event?.txType !== 'create' || !event.mint) return
  const mint = String(event.mint)
  if (live.has(mint)) return // the relay repeats itself

  const coin = toCoin(event)
  live.set(mint, coin)
  while (live.size > BUFFER_MAX) {
    const oldest = live.keys().next().value
    if (oldest === undefined) break
    live.delete(oldest)
  }

  pending.set(mint, coin)
  scheduleFlush()

  // Fill in art and blurb after the fact, then push the coin again.
  void metadata(event.uri).then((meta) => {
    if (!meta) return
    const current = live.get(mint)
    if (!current) return
    current.image = meta.image
    current.description = meta.description.slice(0, 240)
    pending.set(mint, current)
    scheduleFlush()
  })
}

function connect() {
  if (closed) return

  let ws
  try {
    ws = new WebSocket(UPSTREAM, { headers: { origin: 'https://pumpportal.fun' } })
  } catch {
    retry()
    return
  }
  socket = ws

  ws.on('open', () => {
    attempt = 0
    ws.send(JSON.stringify({ method: 'subscribeNewToken' }))
    console.log('[pump] live feed connected')
  })

  ws.on('message', (raw) => {
    let event
    try {
      event = JSON.parse(String(raw))
    } catch {
      return
    }
    if (event?.message) return // subscription acknowledgement
    handle(event)
  })

  ws.on('close', () => {
    if (socket === ws) socket = null
    retry()
  })

  ws.on('error', () => ws.close())
}

function retry() {
  if (closed) return
  attempt = Math.min(attempt + 1, 6)
  const delay = 1000 * 2 ** (attempt - 1)
  console.warn(`[pump] live feed down, retrying in ${delay}ms`)
  setTimeout(connect, delay)
}

export function startPumpLive(onBatch) {
  emit = typeof onBatch === 'function' ? onBatch : () => {}
  closed = false
  connect()
}

export function stopPumpLive() {
  closed = true
  if (flushTimer) clearTimeout(flushTimer)
  socket?.close()
  socket = null
}

export function liveStatus() {
  return {
    connected: socket?.readyState === WebSocket.OPEN,
    buffered: live.size,
    solUsd,
  }
}
