import { useCallback, useEffect, useRef, useState } from 'react'
import { MenuBar, type MenuDef } from '../os/Menu'
import { useShell, type WindowInstance } from '../os/store'
import './paint.css'

/* ------------------------------------------------------------------ *
 * Paint
 *
 * Two stacked canvases: the committed bitmap, and a preview layer that
 * shapes are rubber-banded onto while the pointer is down. Undo snapshots
 * the bitmap before each stroke.
 *
 * As in the original, the left button paints in the foreground colour and
 * the right button paints in the background colour.
 * ------------------------------------------------------------------ */

const W = 720
const H = 470
const UNDO_MAX = 16

type Tool =
  | 'pencil'
  | 'brush'
  | 'eraser'
  | 'airbrush'
  | 'fill'
  | 'picker'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'rectFilled'

const PALETTE = [
  '#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080',
  '#800080', '#808040', '#004040', '#0080ff', '#004080', '#8000ff', '#804000',
  '#ffffff', '#c0c0c0', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff',
  '#ff00ff', '#ffff80', '#00ff80', '#80ffff', '#8080ff', '#ff0080', '#ff8040',
]

const SIZES = [1, 2, 4, 8]

interface Point {
  x: number
  y: number
}

export function Paint({ win }: { win: WindowInstance }) {
  const baseRef = useRef<HTMLCanvasElement>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const undoStack = useRef<ImageData[]>([])
  const stroke = useRef<{ from: Point; last: Point; button: number } | null>(null)

  const [tool, setTool] = useState<Tool>('pencil')
  const [size, setSize] = useState(2)
  const [fg, setFg] = useState('#000000')
  const [bg, setBg] = useState('#ffffff')
  const [pos, setPos] = useState<Point | null>(null)
  const [dirty, setDirty] = useState(false)

  const setTitle = useShell((s) => s.setTitle)
  const close = useShell((s) => s.close)

  useEffect(() => {
    setTitle(win.id, `${dirty ? '*' : ''}untitled - Paint`)
  }, [dirty, setTitle, win.id])

  const ctxOf = (ref: React.RefObject<HTMLCanvasElement | null>) =>
    ref.current?.getContext('2d', { willReadFrequently: true }) ?? null

  /* -- Canvas bootstrap -------------------------------------------- */

  useEffect(() => {
    const ctx = ctxOf(baseRef)
    if (!ctx) return
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, W, H)
  }, [])

  const snapshot = useCallback(() => {
    const ctx = ctxOf(baseRef)
    if (!ctx) return
    undoStack.current.push(ctx.getImageData(0, 0, W, H))
    if (undoStack.current.length > UNDO_MAX) undoStack.current.shift()
  }, [])

  const undo = useCallback(() => {
    const ctx = ctxOf(baseRef)
    const last = undoStack.current.pop()
    if (!ctx || !last) return
    ctx.putImageData(last, 0, 0)
    setDirty(true)
  }, [])

  const clearAll = useCallback(() => {
    const ctx = ctxOf(baseRef)
    if (!ctx) return
    snapshot()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, W, H)
    setDirty(false)
  }, [snapshot])

  /* -- Painting primitives ------------------------------------------ */

  const strokeStyle = useCallback(
    (ctx: CanvasRenderingContext2D, button: number) => {
      const colour = tool === 'eraser' ? bg : button === 2 ? bg : fg
      ctx.strokeStyle = colour
      ctx.fillStyle = colour
      ctx.lineWidth = tool === 'eraser' ? Math.max(6, size * 4) : size
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
    },
    [bg, fg, size, tool],
  )

  const pointFrom = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.round(((event.clientX - rect.left) / rect.width) * W),
      y: Math.round(((event.clientY - rect.top) / rect.height) * H),
    }
  }

  /** Scanline flood fill over the raw pixel buffer. */
  const floodFill = useCallback((start: Point, hex: string) => {
    const ctx = ctxOf(baseRef)
    if (!ctx) return
    const img = ctx.getImageData(0, 0, W, H)
    const data = img.data

    const at = (x: number, y: number) => (y * W + x) * 4
    const idx0 = at(start.x, start.y)
    const target = [data[idx0], data[idx0 + 1], data[idx0 + 2], data[idx0 + 3]]

    const r = parseInt(hex.slice(1, 3), 16)
    const g = parseInt(hex.slice(3, 5), 16)
    const b = parseInt(hex.slice(5, 7), 16)
    if (target[0] === r && target[1] === g && target[2] === b && target[3] === 255) return

    const matches = (i: number) =>
      data[i] === target[0] &&
      data[i + 1] === target[1] &&
      data[i + 2] === target[2] &&
      data[i + 3] === target[3]

    const stack: Point[] = [start]
    while (stack.length) {
      const p = stack.pop()
      if (!p) break
      let { x } = p
      const { y } = p
      if (y < 0 || y >= H) continue
      while (x >= 0 && matches(at(x, y))) x--
      x++

      let spanUp = false
      let spanDown = false
      while (x < W && matches(at(x, y))) {
        const i = at(x, y)
        data[i] = r
        data[i + 1] = g
        data[i + 2] = b
        data[i + 3] = 255

        if (y > 0) {
          const up = matches(at(x, y - 1))
          if (up && !spanUp) {
            stack.push({ x, y: y - 1 })
            spanUp = true
          } else if (!up) {
            spanUp = false
          }
        }
        if (y < H - 1) {
          const down = matches(at(x, y + 1))
          if (down && !spanDown) {
            stack.push({ x, y: y + 1 })
            spanDown = true
          } else if (!down) {
            spanDown = false
          }
        }
        x++
      }
    }
    ctx.putImageData(img, 0, 0)
  }, [])

  const pickColour = useCallback(
    (p: Point, button: number) => {
      const ctx = ctxOf(baseRef)
      if (!ctx) return
      const [r, g, b] = ctx.getImageData(p.x, p.y, 1, 1).data
      const hex = `#${[r, g, b].map((v) => (v ?? 0).toString(16).padStart(2, '0')).join('')}`
      if (button === 2) setBg(hex)
      else setFg(hex)
    },
    [],
  )

  const spray = useCallback(
    (ctx: CanvasRenderingContext2D, p: Point) => {
      const radius = size * 4
      for (let i = 0; i < radius * 2; i++) {
        const a = Math.random() * Math.PI * 2
        const d = Math.random() * radius
        ctx.fillRect(Math.round(p.x + Math.cos(a) * d), Math.round(p.y + Math.sin(a) * d), 1, 1)
      }
    },
    [size],
  )

  /** Rubber-band preview for the shape tools. */
  const drawShape = useCallback(
    (ctx: CanvasRenderingContext2D, from: Point, to: Point) => {
      ctx.beginPath()
      if (tool === 'line') {
        ctx.moveTo(from.x, from.y)
        ctx.lineTo(to.x, to.y)
        ctx.stroke()
      } else if (tool === 'rect' || tool === 'rectFilled') {
        const x = Math.min(from.x, to.x)
        const y = Math.min(from.y, to.y)
        const w = Math.abs(to.x - from.x)
        const h = Math.abs(to.y - from.y)
        if (tool === 'rectFilled') ctx.fillRect(x, y, w, h)
        else ctx.strokeRect(x, y, w, h)
      } else if (tool === 'ellipse') {
        const cx = (from.x + to.x) / 2
        const cy = (from.y + to.y) / 2
        ctx.ellipse(cx, cy, Math.abs(to.x - from.x) / 2, Math.abs(to.y - from.y) / 2, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
    },
    [tool],
  )

  /* -- Pointer handling --------------------------------------------- */

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.button !== 0 && event.button !== 2) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      const p = pointFrom(event)

      if (tool === 'picker') {
        pickColour(p, event.button)
        return
      }

      snapshot()
      setDirty(true)
      stroke.current = { from: p, last: p, button: event.button }

      const ctx = ctxOf(baseRef)
      if (!ctx) return
      strokeStyle(ctx, event.button)

      if (tool === 'fill') {
        floodFill(p, event.button === 2 ? bg : fg)
        stroke.current = null
        return
      }
      if (tool === 'airbrush') {
        spray(ctx, p)
        return
      }
      if (tool === 'pencil' || tool === 'brush' || tool === 'eraser') {
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(p.x + 0.01, p.y)
        ctx.stroke()
      }
    },
    [bg, fg, floodFill, pickColour, snapshot, spray, strokeStyle, tool],
  )

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const p = pointFrom(event)
      setPos(p)

      const s = stroke.current
      if (!s) return

      const base = ctxOf(baseRef)
      const preview = ctxOf(previewRef)
      if (!base || !preview) return

      if (tool === 'pencil' || tool === 'brush' || tool === 'eraser') {
        strokeStyle(base, s.button)
        base.beginPath()
        base.moveTo(s.last.x, s.last.y)
        base.lineTo(p.x, p.y)
        base.stroke()
        s.last = p
        return
      }

      if (tool === 'airbrush') {
        strokeStyle(base, s.button)
        spray(base, p)
        return
      }

      // Shape tools live on the preview layer until release.
      preview.clearRect(0, 0, W, H)
      strokeStyle(preview, s.button)
      drawShape(preview, s.from, p)
    },
    [drawShape, spray, strokeStyle, tool],
  )

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const s = stroke.current
      stroke.current = null
      if (!s) return

      const base = ctxOf(baseRef)
      const preview = ctxOf(previewRef)
      if (!base || !preview) return
      preview.clearRect(0, 0, W, H)

      if (tool === 'line' || tool === 'rect' || tool === 'rectFilled' || tool === 'ellipse') {
        strokeStyle(base, s.button)
        drawShape(base, s.from, pointFrom(event))
      }
    },
    [drawShape, strokeStyle, tool],
  )

  /* -- Save ---------------------------------------------------------- */

  const save = useCallback(() => {
    const canvas = baseRef.current
    if (!canvas) return
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'untitled.png'
      a.click()
      URL.revokeObjectURL(url)
    }, 'image/png')
  }, [])

  const menus: MenuDef[] = [
    {
      label: 'File',
      items: [
        { type: 'item', label: 'New', accel: 'Ctrl+N', onSelect: clearAll },
        { type: 'item', label: 'Save As...', accel: 'Ctrl+S', onSelect: save },
        { type: 'separator' },
        { type: 'item', label: 'Exit', onSelect: () => close(win.id) },
      ],
    },
    {
      label: 'Edit',
      items: [
        {
          type: 'item',
          label: 'Undo',
          accel: 'Ctrl+Z',
          disabled: undoStack.current.length === 0,
          onSelect: undo,
        },
      ],
    },
    {
      label: 'Image',
      items: [
        { type: 'item', label: 'Clear Image', accel: 'Ctrl+Shift+N', onSelect: clearAll },
        {
          type: 'item',
          label: 'Flip Horizontal',
          onSelect: () => {
            const ctx = ctxOf(baseRef)
            const canvas = baseRef.current
            if (!ctx || !canvas) return
            snapshot()
            const copy = document.createElement('canvas')
            copy.width = W
            copy.height = H
            copy.getContext('2d')?.drawImage(canvas, 0, 0)
            ctx.save()
            ctx.translate(W, 0)
            ctx.scale(-1, 1)
            ctx.drawImage(copy, 0, 0)
            ctx.restore()
            setDirty(true)
          },
        },
        {
          type: 'item',
          label: 'Invert Colors',
          onSelect: () => {
            const ctx = ctxOf(baseRef)
            if (!ctx) return
            snapshot()
            const img = ctx.getImageData(0, 0, W, H)
            for (let i = 0; i < img.data.length; i += 4) {
              img.data[i] = 255 - (img.data[i] ?? 0)
              img.data[i + 1] = 255 - (img.data[i + 1] ?? 0)
              img.data[i + 2] = 255 - (img.data[i + 2] ?? 0)
            }
            ctx.putImageData(img, 0, 0)
            setDirty(true)
          },
        },
      ],
    },
  ]

  return (
    <div className="paint">
      <MenuBar menus={menus} />

      <div className="paint__main">
        <div className="paint__tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="paint__tool"
              data-active={tool === t.id}
              onClick={() => setTool(t.id)}
              title={t.label}
              aria-label={t.label}
              aria-pressed={tool === t.id}
            >
              {t.glyph}
            </button>
          ))}

          <div className="paint__options">
            {SIZES.map((s) => (
              <button
                key={s}
                type="button"
                className="paint__size"
                data-active={size === s}
                onClick={() => setSize(s)}
                aria-label={`Brush size ${s}`}
                aria-pressed={size === s}
              >
                <span style={{ width: Math.max(2, s * 2 + 1), height: Math.max(2, s * 2 + 1) }} />
              </button>
            ))}
          </div>
        </div>

        <div className="paint__canvas-area xp-scroll">
          <div className="paint__canvas-wrap">
            <canvas
              ref={baseRef}
              width={W}
              height={H}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={() => setPos(null)}
              onContextMenu={(e) => e.preventDefault()}
            />
            <canvas ref={previewRef} width={W} height={H} />
          </div>
        </div>
      </div>

      <div className="paint__palette">
        <div className="paint__current" title="Foreground / background">
          <i style={{ background: fg }} />
          <i style={{ background: bg }} />
        </div>
        <div className="paint__swatches">
          {PALETTE.map((colour) => (
            <button
              key={colour}
              type="button"
              className="paint__swatch"
              style={{ background: colour }}
              onClick={() => setFg(colour)}
              onContextMenu={(e) => {
                e.preventDefault()
                setBg(colour)
              }}
              title={`${colour} — click for foreground, right-click for background`}
              aria-label={`Colour ${colour}`}
            />
          ))}
        </div>
        <p className="paint__hint">
          Left button paints with the foreground colour, right button with the background.
        </p>
      </div>

      <div className="statusbar">
        <div className="statusbar__pane statusbar__pane--grow">
          For Help, click Help Topics on the Help Menu.
        </div>
        <div className="statusbar__pane" style={{ minWidth: 92 }}>
          {pos ? `${pos.x},${pos.y}` : ''}
        </div>
        <div className="statusbar__pane" style={{ minWidth: 92 }}>
          {W} x {H}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Tool glyphs — drawn rather than iconified, to match the 16px originals.
 * ------------------------------------------------------------------ */

const TOOLS: { id: Tool; label: string; glyph: React.ReactNode }[] = [
  {
    id: 'pencil',
    label: 'Pencil',
    glyph: (
      <svg viewBox="0 0 18 18">
        <path d="M3 15l1-3.5L12 3.5 14.5 6 6.5 14z" />
        <path d="M11 4.5 13.5 7" />
      </svg>
    ),
  },
  {
    id: 'brush',
    label: 'Brush',
    glyph: (
      <svg viewBox="0 0 18 18">
        <path d="M12.5 3.5 8 8l2 2 4.5-4.5z" />
        <path d="M8 8c-2 .5-3.5 2-3.5 4S3 15 3 15s2.5.5 4-1 1-3.5 1-3.5" />
      </svg>
    ),
  },
  {
    id: 'eraser',
    label: 'Eraser',
    glyph: (
      <svg viewBox="0 0 18 18">
        <path d="M3 12.5 9.5 6l4.5 4.5L10.5 14H4z" />
        <path d="M6.5 9.5 11 14" />
      </svg>
    ),
  },
  {
    id: 'airbrush',
    label: 'Airbrush',
    glyph: (
      <svg viewBox="0 0 18 18">
        <path d="M6 14V8l4-2.5V14z" />
        <circle cx="13.5" cy="4.5" r="0.9" />
        <circle cx="15.5" cy="7" r="0.9" />
        <circle cx="13" cy="8.5" r="0.9" />
      </svg>
    ),
  },
  {
    id: 'fill',
    label: 'Fill With Color',
    glyph: (
      <svg viewBox="0 0 18 18">
        <path d="M4 9 9 4l5 5-5 5z" />
        <path d="M15 11c1 1.6 1 3 0 3s-1-1.4 0-3z" />
      </svg>
    ),
  },
  {
    id: 'picker',
    label: 'Pick Color',
    glyph: (
      <svg viewBox="0 0 18 18">
        <path d="M14.5 3.5 16 5l-7 7-2.5 1 1-2.5z" />
        <path d="M4 15h3" />
      </svg>
    ),
  },
  {
    id: 'line',
    label: 'Line',
    glyph: (
      <svg viewBox="0 0 18 18">
        <path d="M3 15 15 3" />
      </svg>
    ),
  },
  {
    id: 'rect',
    label: 'Rectangle',
    glyph: (
      <svg viewBox="0 0 18 18">
        <rect x="3" y="5" width="12" height="9" />
      </svg>
    ),
  },
  {
    id: 'rectFilled',
    label: 'Filled Rectangle',
    glyph: (
      <svg viewBox="0 0 18 18">
        <rect x="3" y="5" width="12" height="9" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: 'ellipse',
    label: 'Ellipse',
    glyph: (
      <svg viewBox="0 0 18 18">
        <ellipse cx="9" cy="9" rx="6.2" ry="4.8" />
      </svg>
    ),
  },
]
