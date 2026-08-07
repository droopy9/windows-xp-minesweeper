import {
  BALL_R,
  BUMPERS,
  CANVAS_H,
  CANVAS_W,
  DECK_H,
  DROP_TARGETS,
  FLIPPER_LEFT,
  FLIPPER_RIGHT,
  LANE_LEFT,
  LANE_RIGHT,
  LANE_X,
  MISSIONS,
  PLAYFIELD_H,
  PLAYFIELD_W,
  PLUNGER_REST_Y,
  RANKS,
  RANK_LANES,
  REENTRY,
  SAUCER,
  SLING_LEFT,
  SLING_RIGHT,
  WALLS,
  type FlipperDef,
} from './table'
import type { Flipper, PinballState } from './engine'

/* ------------------------------------------------------------------ *
 * Space Cadet — painter
 *
 * Two layers. The playfield art never changes, so it is baked once per
 * resize into an offscreen canvas; each frame then blits that and draws
 * only what moves. At 60fps on a 300x584 table that is the difference
 * between a warm laptop and a cool one.
 *
 * The look: deep space navy, chrome rails, cyan and magenta inserts,
 * and a brushed-steel deck with a red plasma readout — the palette the
 * original used to make a 1995 desktop feel like an arcade.
 * ------------------------------------------------------------------ */

const NAVY_TOP = '#0b1338'
const NAVY_BOTTOM = '#050a20'
const LANE_FILL = '#16205a'
const CHROME_LIGHT = '#e6eeff'
const CHROME_MID = '#93a7d8'
const CHROME_DARK = '#3d4c7e'
const CYAN = '#4fe3ff'
const MAGENTA = '#ff5ec7'
const AMBER = '#ffcb45'

const DECK_FACE = '#b9bcc4'
const LED_RED = '#ff3b2f'
const LED_DIM = '#3a0f0c'

export interface Renderer {
  /** CSS pixel size of the drawing area. Re-bakes the static layer. */
  resize(width: number, height: number): void
  draw(state: PinballState, timeMs: number, paused: boolean): void
  /** Table-unit position of a CSS-pixel point, for pointer input. */
  toTable(clientX: number, clientY: number, rect: DOMRect): { x: number; y: number }
}

/** Deterministic starfield — a reseeded field would shimmer on resize. */
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const STARS = (() => {
  const rand = mulberry32(0x5cade7)
  return Array.from({ length: 90 }, () => ({
    x: rand() * PLAYFIELD_W,
    y: rand() * PLAYFIELD_H,
    r: 0.4 + rand() * 1.1,
    a: 0.25 + rand() * 0.5,
  }))
})()

export function createRenderer(canvas: HTMLCanvasElement): Renderer {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('2D canvas context unavailable')
  const ctx: CanvasRenderingContext2D = context

  let scale = 1
  let dpr = 1
  let offsetX = 0
  let offsetY = 0
  let statik: HTMLCanvasElement | null = null

  function resize(width: number, height: number): void {
    dpr = Math.min(2, window.devicePixelRatio || 1)
    scale = Math.min(width / CANVAS_W, height / CANVAS_H)
    offsetX = (width - CANVAS_W * scale) / 2
    offsetY = (height - CANVAS_H * scale) / 2

    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`

    statik = bakeStatic(scale * dpr)
  }

  function draw(state: PinballState, timeMs: number, paused: boolean): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    // Table shake on a nudge, in device pixels so it never resamples.
    const shake = state.tilt.shake > 0 ? state.tilt.shake * 9 : 0
    const jitterX = shake > 0 ? Math.sin(timeMs / 18) * shake : 0
    const jitterY = shake > 0 ? Math.cos(timeMs / 13) * shake * 0.4 : 0

    if (statik) ctx.drawImage(statik, offsetX * dpr + jitterX, offsetY * dpr + jitterY)

    ctx.setTransform(
      scale * dpr,
      0,
      0,
      scale * dpr,
      offsetX * dpr + jitterX,
      offsetY * dpr + jitterY,
    )

    drawInserts(ctx, state, timeMs)
    drawTargets(ctx, state)
    drawBumperTops(ctx, state)
    drawSlings(ctx, state)
    drawPlunger(ctx, state)
    drawFlipper(ctx, state.flippers.left, FLIPPER_LEFT)
    drawFlipper(ctx, state.flippers.right, FLIPPER_RIGHT)
    if (state.phase === 'play' || state.phase === 'ready') drawBall(ctx, state)
    drawDeck(ctx, state, timeMs)

    if (paused || state.phase === 'attract' || state.phase === 'over') {
      drawOverlay(ctx, state, paused)
    }
  }

  function toTable(clientX: number, clientY: number, rect: DOMRect) {
    return {
      x: (clientX - rect.left - offsetX) / scale,
      y: (clientY - rect.top - offsetY) / scale,
    }
  }

  return { resize, draw, toTable }
}

/* ------------------------------------------------------------------ *
 * Static layer
 * ------------------------------------------------------------------ */

function bakeStatic(pixelScale: number): HTMLCanvasElement {
  const layer = document.createElement('canvas')
  layer.width = Math.max(1, Math.ceil(CANVAS_W * pixelScale))
  layer.height = Math.max(1, Math.ceil(CANVAS_H * pixelScale))
  const c = layer.getContext('2d')
  if (!c) return layer
  c.setTransform(pixelScale, 0, 0, pixelScale, 0, 0)

  drawPlayfield(c)
  drawChannelFloor(c)
  drawDecals(c)
  drawWalls(c)
  drawDeckShell(c)
  return layer
}

function drawPlayfield(c: CanvasRenderingContext2D): void {
  const sky = c.createLinearGradient(0, 0, 0, PLAYFIELD_H)
  sky.addColorStop(0, NAVY_TOP)
  sky.addColorStop(0.55, '#0a1130')
  sky.addColorStop(1, NAVY_BOTTOM)
  c.fillStyle = sky
  c.fillRect(0, 0, PLAYFIELD_W, PLAYFIELD_H)

  for (const s of STARS) {
    c.globalAlpha = s.a
    c.fillStyle = '#dce8ff'
    c.beginPath()
    c.arc(s.x, s.y, s.r, 0, Math.PI * 2)
    c.fill()
  }
  c.globalAlpha = 1

  // Nebula behind the bumpers.
  const neb = c.createRadialGradient(150, 200, 10, 150, 200, 150)
  neb.addColorStop(0, 'rgba(90,60,190,0.42)')
  neb.addColorStop(0.5, 'rgba(50,40,150,0.18)')
  neb.addColorStop(1, 'rgba(10,16,50,0)')
  c.fillStyle = neb
  c.fillRect(0, 60, PLAYFIELD_W, 320)

  // Planet limb across the lower playfield.
  c.save()
  c.beginPath()
  c.rect(0, 300, PLAYFIELD_W, 200)
  c.clip()
  const planet = c.createRadialGradient(150, 560, 60, 150, 560, 200)
  planet.addColorStop(0, '#2b3f8f')
  planet.addColorStop(0.7, '#1a2a63')
  planet.addColorStop(1, 'rgba(12,20,60,0)')
  c.fillStyle = planet
  c.beginPath()
  c.arc(150, 560, 200, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = 'rgba(120,180,255,0.28)'
  c.lineWidth = 1.4
  c.beginPath()
  c.arc(150, 560, 200, Math.PI, Math.PI * 2)
  c.stroke()
  c.restore()
}

/** The horseshoe channel and the launch lane read as a lit corridor. */
function drawChannelFloor(c: CanvasRenderingContext2D): void {
  c.save()
  c.strokeStyle = LANE_FILL
  c.lineWidth = 34
  c.lineCap = 'round'
  c.beginPath()
  c.moveTo(LANE_X, 480)
  c.lineTo(LANE_X, 150)
  c.arc(214, 150, 53, 0, -Math.PI / 2, true)
  c.lineTo(78, 97)
  c.arc(78, 150, 53, -Math.PI / 2, Math.PI, true)
  c.stroke()

  // Centre stripe, the way a real lane is decalled.
  c.strokeStyle = 'rgba(79,227,255,0.14)'
  c.lineWidth = 2
  c.setLineDash([7, 9])
  c.stroke()
  c.setLineDash([])
  c.restore()
}

function drawDecals(c: CanvasRenderingContext2D): void {
  // Bumper bed.
  c.save()
  const bed = c.createRadialGradient(150, 200, 20, 150, 200, 110)
  bed.addColorStop(0, 'rgba(255,94,199,0.16)')
  bed.addColorStop(1, 'rgba(255,94,199,0)')
  c.fillStyle = bed
  c.beginPath()
  c.arc(150, 200, 110, 0, Math.PI * 2)
  c.fill()
  c.restore()

  // Mission bank label.
  c.save()
  c.fillStyle = 'rgba(160,190,255,0.5)'
  c.font = '600 9px Tahoma, sans-serif'
  c.textAlign = 'center'
  c.fillText('MISSION', 71, 296)
  c.restore()

  // Saucer surround.
  c.save()
  const hole = c.createRadialGradient(SAUCER.x, SAUCER.y, 2, SAUCER.x, SAUCER.y, 26)
  hole.addColorStop(0, 'rgba(79,227,255,0.5)')
  hole.addColorStop(1, 'rgba(79,227,255,0)')
  c.fillStyle = hole
  c.beginPath()
  c.arc(SAUCER.x, SAUCER.y, 26, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#03060f'
  c.beginPath()
  c.arc(SAUCER.x, SAUCER.y, SAUCER.r, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = CHROME_MID
  c.lineWidth = 1.6
  c.stroke()
  c.fillStyle = 'rgba(160,190,255,0.6)'
  c.font = '600 8px Tahoma, sans-serif'
  c.textAlign = 'center'
  c.fillText('HYPERSPACE', SAUCER.x, SAUCER.y + 26)
  c.restore()

  // Lane letters under the ceiling, unlit — the inserts light on top.
  c.save()
  c.fillStyle = 'rgba(140,175,240,0.35)'
  c.font = '600 8px Tahoma, sans-serif'
  c.textAlign = 'center'
  c.fillText('RANK', 150, 126)
  c.restore()
}

function drawWalls(c: CanvasRenderingContext2D): void {
  const path = new Path2D()
  for (const w of WALLS) {
    path.moveTo(w.ax, w.ay)
    path.lineTo(w.bx, w.by)
  }

  c.save()
  c.lineCap = 'round'
  c.lineJoin = 'round'

  // Shadow, body, then a highlight pass — the cheapest convincing chrome.
  c.strokeStyle = 'rgba(0,0,0,0.55)'
  c.lineWidth = 7
  c.stroke(path)

  const metal = c.createLinearGradient(0, 0, PLAYFIELD_W, PLAYFIELD_H)
  metal.addColorStop(0, CHROME_LIGHT)
  metal.addColorStop(0.4, CHROME_MID)
  metal.addColorStop(0.75, CHROME_DARK)
  metal.addColorStop(1, CHROME_MID)
  c.strokeStyle = metal
  c.lineWidth = 5
  c.stroke(path)

  c.strokeStyle = 'rgba(255,255,255,0.55)'
  c.lineWidth = 1.2
  c.stroke(path)
  c.restore()
}

/* ------------------------------------------------------------------ *
 * Dynamic layer
 * ------------------------------------------------------------------ */

function drawInserts(c: CanvasRenderingContext2D, state: PinballState, timeMs: number): void {
  for (let i = 0; i < RANK_LANES.length; i++) {
    const lane = RANK_LANES[i]
    if (!lane) continue
    const lit = state.lanes[i] ?? false
    const flash = state.laneFlash[i] ?? 0
    insert(c, lane.x, lane.y, lane.r, lit, flash, CYAN, lane.label)
  }

  const pulse = 0.5 + 0.5 * Math.sin(timeMs / 260)
  insert(c, REENTRY.x, REENTRY.y, REENTRY.r, true, state.reentryFlash * pulse, AMBER, '')

  // Multiplier pips beside the saucer.
  for (let i = 0; i < 4; i++) {
    const on = state.multiplier > i + 1
    c.fillStyle = on ? MAGENTA : 'rgba(255,94,199,0.16)'
    c.beginPath()
    c.arc(246, 300 + i * 11, 3.2, 0, Math.PI * 2)
    c.fill()
  }
}

function insert(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  lit: boolean,
  flash: number,
  color: string,
  label: string,
): void {
  c.save()
  if (lit || flash > 0) {
    const glow = c.createRadialGradient(x, y, 1, x, y, r * 2.6)
    glow.addColorStop(0, color)
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    c.globalAlpha = 0.35 + flash * 0.5
    c.fillStyle = glow
    c.beginPath()
    c.arc(x, y, r * 2.6, 0, Math.PI * 2)
    c.fill()
    c.globalAlpha = 1
  }
  c.fillStyle = lit ? color : 'rgba(210,230,255,0.16)'
  c.beginPath()
  c.ellipse(x, y, r, r * 0.72, 0, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = 'rgba(255,255,255,0.65)'
  c.lineWidth = 1
  c.stroke()
  if (label !== '') {
    c.fillStyle = lit ? '#04121c' : 'rgba(220,235,255,0.55)'
    c.font = '700 9px Tahoma, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(label, x, y + 0.5)
  }
  c.restore()
}

function drawTargets(c: CanvasRenderingContext2D, state: PinballState): void {
  for (let i = 0; i < DROP_TARGETS.length; i++) {
    const t = DROP_TARGETS[i]
    if (!t) continue
    const standing = state.targets[i] ?? false
    const flash = state.targetFlash[i] ?? 0
    const x = Math.min(t.ax, t.bx)
    const w = Math.abs(t.bx - t.ax)

    c.save()
    if (standing) {
      const face = c.createLinearGradient(0, t.ay - 9, 0, t.ay + 2)
      face.addColorStop(0, '#ffe9a8')
      face.addColorStop(1, '#e0912a')
      c.fillStyle = face
      c.fillRect(x, t.ay - 9, w, 11)
      c.strokeStyle = '#5b3a08'
      c.lineWidth = 1
      c.strokeRect(x + 0.5, t.ay - 8.5, w - 1, 10)
      c.fillStyle = 'rgba(255,255,255,0.7)'
      c.fillRect(x + 1, t.ay - 8, w - 2, 1.6)
    } else {
      c.fillStyle = flash > 0 ? `rgba(255,203,69,${0.25 + flash * 0.4})` : 'rgba(90,110,170,0.35)'
      c.fillRect(x, t.ay - 2, w, 3)
    }
    c.restore()
  }
}

function drawBumperTops(c: CanvasRenderingContext2D, state: PinballState): void {
  for (let i = 0; i < BUMPERS.length; i++) {
    const b = BUMPERS[i]
    if (!b) continue
    const flash = state.bumperFlash[i] ?? 0

    c.save()
    if (b.scoring) {
      if (flash > 0) {
        const glow = c.createRadialGradient(b.x, b.y, 2, b.x, b.y, b.r * 2.8)
        glow.addColorStop(0, `rgba(255,255,255,${0.5 * flash})`)
        glow.addColorStop(0.4, `rgba(79,227,255,${0.4 * flash})`)
        glow.addColorStop(1, 'rgba(0,0,0,0)')
        c.fillStyle = glow
        c.beginPath()
        c.arc(b.x, b.y, b.r * 2.8, 0, Math.PI * 2)
        c.fill()
      }
      // Skirt.
      c.fillStyle = '#101a44'
      c.beginPath()
      c.arc(b.x, b.y + 1.5, b.r + 2, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = CHROME_MID
      c.lineWidth = 1.6
      c.stroke()

      // Cap.
      const cap = c.createRadialGradient(b.x - 4, b.y - 5, 1, b.x, b.y, b.r)
      const hot = flash > 0.2
      cap.addColorStop(0, '#ffffff')
      cap.addColorStop(0.35, hot ? '#9ff4ff' : CYAN)
      cap.addColorStop(1, hot ? '#1f7fa8' : '#12527a')
      c.fillStyle = cap
      c.beginPath()
      c.arc(b.x, b.y, b.r, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = 'rgba(255,255,255,0.8)'
      c.lineWidth = 1
      c.stroke()

      c.fillStyle = 'rgba(4,20,32,0.85)'
      c.beginPath()
      c.arc(b.x, b.y, 3.2, 0, Math.PI * 2)
      c.fill()
    } else {
      const post = c.createRadialGradient(b.x - 2, b.y - 2, 0.5, b.x, b.y, b.r)
      post.addColorStop(0, CHROME_LIGHT)
      post.addColorStop(1, CHROME_DARK)
      c.fillStyle = post
      c.beginPath()
      c.arc(b.x, b.y, b.r, 0, Math.PI * 2)
      c.fill()
    }
    c.restore()
  }
}

function drawSlings(c: CanvasRenderingContext2D, state: PinballState): void {
  const faces = [
    { ...SLING_LEFT, flash: state.slingFlash.left },
    { ...SLING_RIGHT, flash: state.slingFlash.right },
  ]
  for (const f of faces) {
    c.save()
    c.lineCap = 'round'
    c.strokeStyle = f.flash > 0 ? `rgba(255,255,255,${0.5 + f.flash * 0.5})` : '#e23b2f'
    c.lineWidth = f.flash > 0 ? 6 : 5
    c.beginPath()
    c.moveTo(f.ax, f.ay)
    c.lineTo(f.bx, f.by)
    c.stroke()
    c.strokeStyle = 'rgba(255,255,255,0.35)'
    c.lineWidth = 1.2
    c.stroke()
    c.restore()
  }
}

function drawPlunger(c: CanvasRenderingContext2D, state: PinballState): void {
  const pull = state.phase === 'ready' ? state.plunger.pull : 0
  const headY = PLUNGER_REST_Y + pull * 16

  c.save()
  // Spring.
  c.strokeStyle = '#9aa6c4'
  c.lineWidth = 2
  c.beginPath()
  const coils = 7
  for (let i = 0; i <= coils; i++) {
    const y = headY + 6 + (i / coils) * (PLAYFIELD_H - headY - 10)
    const x = LANE_X + (i % 2 === 0 ? -8 : 8)
    if (i === 0) c.moveTo(x, y)
    else c.lineTo(x, y)
  }
  c.stroke()

  // Head.
  const head = c.createLinearGradient(LANE_LEFT, 0, LANE_RIGHT, 0)
  head.addColorStop(0, '#6e7a99')
  head.addColorStop(0.4, '#e8eefc')
  head.addColorStop(1, '#5d6883')
  c.fillStyle = head
  c.fillRect(LANE_X - 11, headY, 22, 7)
  c.strokeStyle = '#2b3350'
  c.lineWidth = 1
  c.strokeRect(LANE_X - 11, headY + 0.5, 22, 6)
  c.restore()
}

function drawFlipper(c: CanvasRenderingContext2D, flipper: Flipper, def: FlipperDef): void {
  const tipX = def.px + Math.cos(flipper.angle) * def.length
  const tipY = def.py + Math.sin(flipper.angle) * def.length

  c.save()
  c.lineCap = 'round'

  c.strokeStyle = 'rgba(0,0,0,0.5)'
  c.lineWidth = def.radius * 2 + 2
  c.beginPath()
  c.moveTo(def.px, def.py + 1.5)
  c.lineTo(tipX, tipY + 1.5)
  c.stroke()

  const bat = c.createLinearGradient(def.px, def.py - 6, tipX, tipY + 6)
  bat.addColorStop(0, '#fff3f0')
  bat.addColorStop(0.35, '#e8433a')
  bat.addColorStop(1, '#8f1b16')
  c.strokeStyle = bat
  c.lineWidth = def.radius * 2
  c.beginPath()
  c.moveTo(def.px, def.py)
  c.lineTo(tipX, tipY)
  c.stroke()

  c.strokeStyle = 'rgba(255,255,255,0.5)'
  c.lineWidth = 1.4
  c.beginPath()
  c.moveTo(def.px, def.py - 2.2)
  c.lineTo(tipX, tipY - 2.2)
  c.stroke()

  // Pivot hub.
  const hub = c.createRadialGradient(def.px - 1.5, def.py - 1.5, 0.5, def.px, def.py, 4.5)
  hub.addColorStop(0, CHROME_LIGHT)
  hub.addColorStop(1, CHROME_DARK)
  c.fillStyle = hub
  c.beginPath()
  c.arc(def.px, def.py, 4.5, 0, Math.PI * 2)
  c.fill()
  c.restore()
}

function drawBall(c: CanvasRenderingContext2D, state: PinballState): void {
  const { x, y } = state.ball
  c.save()

  c.fillStyle = 'rgba(0,0,0,0.45)'
  c.beginPath()
  c.ellipse(x + 2.5, y + 3.5, BALL_R * 0.95, BALL_R * 0.7, 0, 0, Math.PI * 2)
  c.fill()

  const chrome = c.createRadialGradient(x - 2.6, y - 3, 0.6, x, y, BALL_R)
  chrome.addColorStop(0, '#ffffff')
  chrome.addColorStop(0.3, '#d6dded')
  chrome.addColorStop(0.68, '#8e9ab5')
  chrome.addColorStop(1, '#3f4761')
  c.fillStyle = chrome
  c.beginPath()
  c.arc(x, y, BALL_R, 0, Math.PI * 2)
  c.fill()

  // Reflected table light along the lower rim.
  c.strokeStyle = 'rgba(120,190,255,0.55)'
  c.lineWidth = 1
  c.beginPath()
  c.arc(x, y, BALL_R - 0.8, Math.PI * 0.15, Math.PI * 0.85)
  c.stroke()

  c.fillStyle = 'rgba(255,255,255,0.95)'
  c.beginPath()
  c.ellipse(x - 2.4, y - 2.8, 1.7, 1.2, -0.6, 0, Math.PI * 2)
  c.fill()
  c.restore()
}

/* ------------------------------------------------------------------ *
 * Deck
 * ------------------------------------------------------------------ */

function drawDeckShell(c: CanvasRenderingContext2D): void {
  const top = PLAYFIELD_H

  // Apron: the metal lip between playfield and deck.
  const apron = c.createLinearGradient(0, top - 18, 0, top)
  apron.addColorStop(0, 'rgba(10,16,44,0)')
  apron.addColorStop(1, '#070c22')
  c.fillStyle = apron
  c.fillRect(0, top - 18, PLAYFIELD_W, 18)

  const face = c.createLinearGradient(0, top, 0, top + DECK_H)
  face.addColorStop(0, '#e7e9ee')
  face.addColorStop(0.06, DECK_FACE)
  face.addColorStop(0.9, '#8d919b')
  face.addColorStop(1, '#6f737d')
  c.fillStyle = face
  c.fillRect(0, top, PLAYFIELD_W, DECK_H)

  // Brushed grain.
  c.save()
  c.globalAlpha = 0.14
  c.strokeStyle = '#ffffff'
  c.lineWidth = 0.5
  for (let y = top + 2; y < top + DECK_H; y += 3) {
    c.beginPath()
    c.moveTo(0, y)
    c.lineTo(PLAYFIELD_W, y)
    c.stroke()
  }
  c.restore()

  // Three readouts on one row, a message strip under them.
  bevel(c, 8, top + 14, 196, 38, true)
  bevel(c, 210, top + 14, 40, 38, true)
  bevel(c, 256, top + 14, 36, 38, true)
  bevel(c, 8, top + 58, 284, 20, true)

  c.fillStyle = '#4b4f59'
  c.font = '600 7px Tahoma, sans-serif'
  c.textAlign = 'left'
  c.fillText('SCORE', 10, top + 11)
  c.fillText('BALL', 212, top + 11)
  c.fillText('MULT', 258, top + 11)
  c.textAlign = 'right'
  c.fillText('3D PINBALL — SPACE CADET', 292, top + 83)
}

/** Sunken (or raised) classic bevel, the same trick the shell uses. */
function bevel(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  sunken: boolean,
): void {
  c.fillStyle = '#120404'
  c.fillRect(x, y, w, h)
  c.strokeStyle = sunken ? '#5c6069' : '#ffffff'
  c.lineWidth = 1
  c.beginPath()
  c.moveTo(x - 0.5, y + h)
  c.lineTo(x - 0.5, y - 0.5)
  c.lineTo(x + w, y - 0.5)
  c.stroke()
  c.strokeStyle = sunken ? '#ffffff' : '#5c6069'
  c.beginPath()
  c.moveTo(x + w + 0.5, y)
  c.lineTo(x + w + 0.5, y + h + 0.5)
  c.lineTo(x, y + h + 0.5)
  c.stroke()
}

function drawDeck(c: CanvasRenderingContext2D, state: PinballState, timeMs: number): void {
  const top = PLAYFIELD_H

  sevenSegment(c, String(state.score), 9, 14, top + 17, 17, 32)
  sevenSegment(c, String(Math.max(0, state.ballsLeft)), 1, 221, top + 17, 17, 32)
  sevenSegment(c, String(state.multiplier), 1, 265, top + 17, 17, 32)

  // Message strip: the live event, else rank and mission on a slow
  // alternation — the ticker the deck of the original never stops
  // running.
  const idle =
    Math.floor(timeMs / 4200) % 2 === 0
      ? `RANK: ${(RANKS[state.rank] ?? '').toUpperCase()}`
      : (MISSIONS[state.rank] ?? '')
  const live = state.messageTtl > 0
  const text = live ? state.message : idle
  const blink = live && state.messageTtl < 1.2 ? 0.55 + 0.45 * Math.sin(timeMs / 90) : 1

  c.save()
  c.globalAlpha = blink
  c.font = '9px "Press Start 2P", "Courier New", monospace'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  // Dim ghost row underneath sells the plasma display.
  c.fillStyle = LED_DIM
  c.fillText(text, 150, top + 69.5, 280)
  c.fillStyle = live ? AMBER : LED_RED
  c.shadowColor = live ? 'rgba(255,203,69,0.8)' : 'rgba(255,59,47,0.8)'
  c.shadowBlur = 6
  c.fillText(text, 150, top + 69, 280)
  c.restore()
}

/* -- Seven-segment digits ------------------------------------------- */

const SEGMENTS: Record<string, readonly number[]> = {
  '0': [0, 1, 2, 3, 4, 5],
  '1': [1, 2],
  '2': [0, 1, 6, 4, 3],
  '3': [0, 1, 6, 2, 3],
  '4': [5, 6, 1, 2],
  '5': [0, 5, 6, 2, 3],
  '6': [0, 5, 4, 3, 2, 6],
  '7': [0, 1, 2],
  '8': [0, 1, 2, 3, 4, 5, 6],
  '9': [0, 1, 2, 3, 5, 6],
}

/** Right-aligned LED readout, unlit segments left faintly visible. */
function sevenSegment(
  c: CanvasRenderingContext2D,
  value: string,
  digits: number,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const padded = value.padStart(digits, ' ').slice(-digits)
  const gap = 3
  for (let i = 0; i < digits; i++) {
    const glyph = padded[i] ?? ' '
    const lit = SEGMENTS[glyph] ?? []
    drawDigit(c, x + i * (w + gap), y, w, h, lit)
  }
}

function drawDigit(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  lit: readonly number[],
): void {
  const t = Math.max(2, h * 0.1)
  const mid = y + h / 2
  // 0 top, 1 top-right, 2 bottom-right, 3 bottom, 4 bottom-left,
  // 5 top-left, 6 middle.
  const bars: readonly [number, number, number, number][] = [
    [x + t, y, w - t * 2, t],
    [x + w - t, y + t, t, h / 2 - t * 1.5],
    [x + w - t, mid + t / 2, t, h / 2 - t * 1.5],
    [x + t, y + h - t, w - t * 2, t],
    [x, mid + t / 2, t, h / 2 - t * 1.5],
    [x, y + t, t, h / 2 - t * 1.5],
    [x + t, mid - t / 2, w - t * 2, t],
  ]

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]
    if (!bar) continue
    const on = lit.includes(i)
    c.fillStyle = on ? LED_RED : LED_DIM
    if (on) {
      c.shadowColor = 'rgba(255,59,47,0.75)'
      c.shadowBlur = 5
    }
    c.fillRect(bar[0], bar[1], bar[2], bar[3])
    c.shadowBlur = 0
  }
}

/* -- Overlays ------------------------------------------------------- */

function drawOverlay(c: CanvasRenderingContext2D, state: PinballState, paused: boolean): void {
  c.save()
  c.fillStyle = 'rgba(4,8,24,0.66)'
  c.fillRect(0, 0, PLAYFIELD_W, PLAYFIELD_H)

  const title = paused ? 'PAUSED' : state.phase === 'over' ? 'GAME OVER' : 'SPACE CADET'
  const sub = paused
    ? 'F3 or click to resume'
    : state.phase === 'over'
      ? `Final score ${state.score.toLocaleString('en-US')}`
      : 'Press F2 to start a new game'

  c.textAlign = 'center'
  c.fillStyle = CYAN
  c.shadowColor = 'rgba(79,227,255,0.7)'
  c.shadowBlur = 14
  c.font = '14px "Press Start 2P", "Courier New", monospace'
  c.fillText(title, PLAYFIELD_W / 2, 226, 270)
  c.shadowBlur = 0

  c.fillStyle = '#cfe0ff'
  c.font = '600 12px Tahoma, sans-serif'
  c.fillText(sub, PLAYFIELD_W / 2, 254)

  if (!paused && state.phase !== 'over') {
    c.fillStyle = 'rgba(207,224,255,0.72)'
    c.font = '11px Tahoma, sans-serif'
    c.fillText('Z / , — left flipper       . / / — right flipper', PLAYFIELD_W / 2, 286)
    c.fillText('Space — plunger        X — nudge the table', PLAYFIELD_W / 2, 304)
  }
  c.restore()
}
