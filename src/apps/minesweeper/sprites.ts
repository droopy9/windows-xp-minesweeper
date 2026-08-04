/* ------------------------------------------------------------------ *
 * Minesweeper sprites
 *
 * The original art is a set of 16x16 / 13x23 / 17x17 bitmaps. Rather
 * than approximate them with vectors or emoji, every sprite here is
 * painted pixel by pixel onto a canvas at its native size and handed to
 * CSS as a data URL. Scaling then happens with `image-rendering:
 * pixelated`, so a 2x board looks like a 2x bitmap and not like a blurry
 * SVG.
 *
 * Everything is built lazily on first use and cached for the session.
 * ------------------------------------------------------------------ */

const CELL = 16
const DIGIT_W = 13
const DIGIT_H = 23
const FACE = 17

const BLACK = '#000000'
const WHITE = '#ffffff'
const RED = '#ff0000'
const YELLOW = '#ffff00'

/** Minimal integer-grid painter. Every coordinate is a whole pixel. */
class Pixels {
  private readonly ctx: CanvasRenderingContext2D
  readonly canvas: HTMLCanvasElement

  constructor(w: number, h: number) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas context unavailable')
    ctx.imageSmoothingEnabled = false
    this.canvas = canvas
    this.ctx = ctx
  }

  fill(color: string): this {
    this.ctx.fillStyle = color
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    return this
  }

  rect(x: number, y: number, w: number, h: number, color: string): this {
    this.ctx.fillStyle = color
    this.ctx.fillRect(x, y, w, h)
    return this
  }

  px(x: number, y: number, color: string): this {
    return this.rect(x, y, 1, 1, color)
  }

  points(list: readonly (readonly [number, number])[], color: string): this {
    for (const [x, y] of list) this.px(x, y, color)
    return this
  }

  /** Rasterises a filled circle on the integer grid — no anti-aliasing. */
  disc(cx: number, cy: number, r: number, color: string): this {
    const r2 = r * r
    const from = Math.floor(cx - r)
    const to = Math.ceil(cx + r)
    for (let y = from; y <= to; y++) {
      for (let x = from; x <= to; x++) {
        const dx = x + 0.5 - cx
        const dy = y + 0.5 - cy
        if (dx * dx + dy * dy <= r2) this.px(x, y, color)
      }
    }
    return this
  }

  /** Bresenham, so diagonals step exactly one pixel at a time. */
  line(x0: number, y0: number, x1: number, y1: number, color: string): this {
    const dx = Math.abs(x1 - x0)
    const dy = -Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1
    const sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    let x = x0
    let y = y0
    for (;;) {
      this.px(x, y, color)
      if (x === x1 && y === y1) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x += sx
      }
      if (e2 <= dx) {
        err += dx
        y += sy
      }
    }
    return this
  }

  /** Paints a `#`/`.` string map at an offset — for glyph-shaped art. */
  map(rows: readonly string[], ox: number, oy: number, color: string): this {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '#') this.px(ox + x, oy + y, color)
      }
    })
    return this
  }

  toURL(): string {
    return this.canvas.toDataURL('image/png')
  }
}

/* ------------------------------------------------------------------ *
 * Cell sprites — 16x16, transparent background
 * ------------------------------------------------------------------ */

/** The classic mine: four straight spikes, two diagonals, a ball and a
 *  single square highlight at the upper left. */
function drawMine(p: Pixels, ink: string = BLACK): Pixels {
  // Straight spikes, 2px wide, running almost the full cell.
  p.rect(7, 1, 2, 14, ink)
  p.rect(1, 7, 14, 2, ink)
  // Short diagonal nubs at the corners. Full-length diagonals would fill
  // the gaps between the spikes and turn the whole sprite into a diamond.
  p.points(
    [
      [3, 3],
      [4, 4],
      [12, 3],
      [11, 4],
      [3, 12],
      [4, 11],
      [12, 12],
      [11, 11],
    ],
    ink,
  )
  p.disc(8, 8, 4.9, ink)
  p.rect(5, 5, 2, 2, WHITE)
  return p
}

/** The same mine in arcade amber — black-on-black is invisible on the
 *  high-score cabinet, which draws on a pure black field. */
function mineArcadeSprite(): string {
  const p = drawMine(new Pixels(CELL, CELL), '#f7e03c')
  // Re-punch the highlight in a warmer white so it reads at 24px.
  p.rect(5, 5, 2, 2, '#fffbe0')
  return p.toURL()
}

function mineSprite(): string {
  return drawMine(new Pixels(CELL, CELL)).toURL()
}

/** A detonated mine sits on a red field — this is the cell you clicked. */
function mineHitSprite(): string {
  const p = new Pixels(CELL, CELL).fill(RED)
  return drawMine(p).toURL()
}

/** A mine you flagged that was never a mine: struck through in red. */
function mineWrongSprite(): string {
  const p = drawMine(new Pixels(CELL, CELL))
  p.line(1, 1, 14, 14, RED)
  p.line(2, 1, 15, 14, RED)
  p.line(14, 1, 1, 14, RED)
  p.line(15, 1, 2, 14, RED)
  return p.toURL()
}

/** Red pennant on a black pole with a two-tier base. */
function flagSprite(): string {
  const p = new Pixels(CELL, CELL)
  // Pennant: a left-pointing triangle whose flat edge meets the pole.
  const pennant: [number, number][] = []
  for (let y = 2; y <= 8; y++) {
    const half = 3 - Math.abs(5 - y)
    for (let x = 9 - half * 2; x <= 9; x++) pennant.push([x, y])
  }
  p.points(pennant, RED)
  p.rect(9, 2, 1, 9, BLACK)
  p.rect(7, 11, 5, 1, BLACK)
  p.rect(5, 12, 9, 1, BLACK)
  return p.toURL()
}

/** The `?` you get from a second right-click. */
function questionSprite(): string {
  return new Pixels(CELL, CELL)
    .map(
      [
        '.###.',
        '#...#',
        '#...#',
        '....#',
        '...#.',
        '..#..',
        '..#..',
        '.....',
        '..#..',
      ],
      5,
      3,
      BLACK,
    )
    .toURL()
}

/* ------------------------------------------------------------------ *
 * Seven-segment counter digits — 13x23
 * ------------------------------------------------------------------ */

const SEG_LIT = '#ff0000'
/* Unlit segments are present but nearly invisible, as on the real LED. */
const SEG_OFF = '#1b0000'
const SEG_BG = '#000000'

type Seg = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g'

const SEG_RECTS: Record<Seg, readonly [number, number, number, number]> = {
  a: [3, 1, 7, 3],
  b: [9, 2, 3, 9],
  c: [9, 12, 3, 9],
  d: [3, 19, 7, 3],
  e: [1, 12, 3, 9],
  f: [1, 2, 3, 9],
  g: [3, 10, 7, 3],
}

const SEG_ON: Record<string, readonly Seg[]> = {
  '0': ['a', 'b', 'c', 'd', 'e', 'f'],
  '1': ['b', 'c'],
  '2': ['a', 'b', 'g', 'e', 'd'],
  '3': ['a', 'b', 'g', 'c', 'd'],
  '4': ['f', 'g', 'b', 'c'],
  '5': ['a', 'f', 'g', 'c', 'd'],
  '6': ['a', 'f', 'g', 'e', 'c', 'd'],
  '7': ['a', 'b', 'c'],
  '8': ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  '9': ['a', 'b', 'c', 'd', 'f', 'g'],
  '-': ['g'],
  ' ': [],
}

function digitSprite(glyph: string): string {
  const p = new Pixels(DIGIT_W, DIGIT_H).fill(SEG_BG)
  const on = new Set(SEG_ON[glyph] ?? [])
  for (const key of Object.keys(SEG_RECTS) as Seg[]) {
    const [x, y, w, h] = SEG_RECTS[key]
    p.rect(x, y, w, h, on.has(key) ? SEG_LIT : SEG_OFF)
  }
  return p.toURL()
}

/* ------------------------------------------------------------------ *
 * Faces — 17x17
 * ------------------------------------------------------------------ */

const SMILE: readonly (readonly [number, number])[] = [
  [4, 9],
  [4, 10],
  [5, 11],
  [6, 12],
  [7, 12],
  [8, 12],
  [9, 12],
  [10, 11],
  [11, 10],
  [11, 9],
]

function faceBase(): Pixels {
  const p = new Pixels(FACE, FACE)
  p.disc(8.5, 8.5, 8.4, BLACK)
  p.disc(8.5, 8.5, 7.4, YELLOW)
  return p
}

function faceSmile(): string {
  const p = faceBase()
  p.rect(5, 5, 2, 3, BLACK)
  p.rect(10, 5, 2, 3, BLACK)
  p.points(SMILE, BLACK)
  return p.toURL()
}

/** Held mouse button: the classic wide-eyed "o" face. */
function faceOh(): string {
  const p = faceBase()
  p.rect(5, 5, 2, 2, BLACK)
  p.rect(10, 5, 2, 2, BLACK)
  p.map(['.###.', '#...#', '#...#', '.###.'], 6, 9, BLACK)
  return p.toURL()
}

/** Loss: X eyes and an inverted mouth. */
function faceDead(): string {
  const p = faceBase()
  // 3x3 crosses, set wide apart — 5x5 ones touch in the middle of a
  // 17px face and read as one scribble.
  const cross = ['#.#', '.#.', '#.#']
  p.map(cross, 4, 5, BLACK)
  p.map(cross, 10, 5, BLACK)
  p.points(
    [
      [4, 13],
      [5, 12],
      [6, 11],
      [7, 11],
      [8, 11],
      [9, 11],
      [10, 12],
      [11, 13],
    ],
    BLACK,
  )
  return p.toURL()
}

/** Win: sunglasses. */
function faceWin(): string {
  const p = faceBase()
  // Inset from the face outline so the lenses read as glasses, not as a
  // black band across the whole head.
  p.rect(3, 4, 11, 1, BLACK)
  p.rect(3, 5, 4, 3, BLACK)
  p.rect(10, 5, 4, 3, BLACK)
  p.rect(7, 5, 3, 1, BLACK)
  p.points(SMILE, BLACK)
  return p.toURL()
}

/* ------------------------------------------------------------------ *
 * Public, lazily-built sprite sheet
 * ------------------------------------------------------------------ */

export interface SpriteSheet {
  mine: string
  mineArcade: string
  mineHit: string
  mineWrong: string
  flag: string
  question: string
  digits: Record<string, string>
  faces: {
    smile: string
    oh: string
    dead: string
    win: string
  }
}

let cache: SpriteSheet | null = null

export function getSprites(): SpriteSheet {
  if (cache) return cache

  const digits: Record<string, string> = {}
  for (const glyph of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '-', ' ']) {
    digits[glyph] = digitSprite(glyph)
  }

  cache = {
    mine: mineSprite(),
    mineArcade: mineArcadeSprite(),
    mineHit: mineHitSprite(),
    mineWrong: mineWrongSprite(),
    flag: flagSprite(),
    question: questionSprite(),
    digits,
    faces: {
      smile: faceSmile(),
      oh: faceOh(),
      dead: faceDead(),
      win: faceWin(),
    },
  }
  return cache
}

export const SPRITE_METRICS = {
  cell: CELL,
  digitWidth: DIGIT_W,
  digitHeight: DIGIT_H,
  face: FACE,
} as const
