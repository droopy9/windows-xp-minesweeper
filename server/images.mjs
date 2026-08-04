/* ------------------------------------------------------------------ *
 * Coin thumbnails
 *
 * Coin art lives on whatever host the creator used — ipfs.io, a handful
 * of CDNs, twimg — and some of it is multi-megabyte artwork being drawn
 * into a 74px box. Proxying lets us cache it and shrink it once instead
 * of shipping megabytes per card.
 *
 * Only URLs this server has seen in a pump.fun payload are eligible, so
 * it cannot be driven as an open proxy into a private network.
 * ------------------------------------------------------------------ */

import { spawn } from 'node:child_process'

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const allowedImages = new Set()
const ALLOWED_MAX = 6000
const imageCache = new Map()
const IMAGE_CACHE_MAX = 300
const IMAGE_BYTES_MAX = 12 * 1024 * 1024
const THUMB = 168

export function allowImage(url) {
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) return
  if (allowedImages.size > ALLOWED_MAX) allowedImages.clear()
  allowedImages.add(url)
}

export function isAllowedImage(url) {
  return allowedImages.has(url)
}

/** Shrinks with ImageMagick when present; falls back to the original. */
function shrink(buffer) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn('magick', [
        '-', '-auto-orient',
        '-resize', `${THUMB}x${THUMB}^`,
        '-gravity', 'center', '-extent', `${THUMB}x${THUMB}`,
        '-quality', '74', '-strip', 'webp:-',
      ])
    } catch {
      resolve(null)
      return
    }

    const chunks = []
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      done(null)
    }, 6000)

    child.stdout.on('data', (c) => chunks.push(c))
    child.on('error', () => {
      clearTimeout(timer)
      done(null)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const out = Buffer.concat(chunks)
      done(code === 0 && out.length > 0 ? out : null)
    })

    child.stdin.on('error', () => {})
    child.stdin.end(buffer)
  })
}

export async function thumbnail(url) {
  const hit = imageCache.get(url)
  if (hit) return hit

  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'image/*' },
    signal: AbortSignal.timeout(9000),
  })
  if (!res.ok) throw new Error(`image ${res.status}`)

  const raw = Buffer.from(await res.arrayBuffer())
  if (raw.length > IMAGE_BYTES_MAX) throw new Error('image too large')

  const small = await shrink(raw)
  const entry = small
    ? { body: small, type: 'image/webp' }
    : { body: raw, type: res.headers.get('content-type') ?? 'image/jpeg' }

  if (imageCache.size >= IMAGE_CACHE_MAX) {
    const oldest = imageCache.keys().next().value
    if (oldest !== undefined) imageCache.delete(oldest)
  }
  imageCache.set(url, entry)
  return entry
}

export const UPSTREAM_UA = UA
