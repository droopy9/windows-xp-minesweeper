import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { useShell, type WindowInstance } from './store'
import { APPS } from '../apps/manifest'
import { Icon } from '../art/icons'

/* ------------------------------------------------------------------ *
 * Luna window frame
 *
 * Drag and resize mutate the element's inline style directly and commit
 * to the store only on pointer-up. Routing every pointermove through
 * React would re-render the app inside the frame sixty times a second
 * for no benefit — Minesweeper would rebuild a 480-cell grid mid-drag.
 * ------------------------------------------------------------------ */

type Edge = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

const EDGES: readonly Edge[] = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']

interface WindowProps {
  win: WindowInstance
  active: boolean
  children: ReactNode
}

export function Window({ win, active, children }: WindowProps) {
  const spec = APPS[win.appId]
  const ref = useRef<HTMLDivElement>(null)
  const { focus, close, minimize, toggleMaximize, move, setRect, clearFresh } = useShell()

  // Let the open animation play once, then drop the class so a later
  // re-render (a new game, a resize) does not replay it.
  useEffect(() => {
    if (!win.fresh) return
    const t = window.setTimeout(() => clearFresh(win.id), 220)
    return () => window.clearTimeout(t)
  }, [win.fresh, win.id, clearFresh])

  const beginDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || win.maximized) return
      const el = ref.current
      if (!el) return
      // Caption buttons live inside the bar; they must not start a drag.
      if ((event.target as HTMLElement).closest('.caption-btn')) return

      event.preventDefault()
      focus(win.id)

      const startX = event.clientX
      const startY = event.clientY
      const originX = el.offsetLeft
      const originY = el.offsetTop
      const bounds = el.getBoundingClientRect()
      const maxX = window.innerWidth - 60
      const minX = 60 - bounds.width
      const maxY = window.innerHeight - 40

      let nextX = originX
      let nextY = originY
      let frame = 0

      const onMove = (e: PointerEvent) => {
        nextX = Math.min(maxX, Math.max(minX, originX + (e.clientX - startX)))
        nextY = Math.min(maxY, Math.max(0, originY + (e.clientY - startY)))
        if (frame) return
        frame = requestAnimationFrame(() => {
          frame = 0
          el.style.left = `${nextX}px`
          el.style.top = `${nextY}px`
        })
      }

      const onUp = () => {
        if (frame) cancelAnimationFrame(frame)
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
        document.body.classList.remove('dragging')
        move(win.id, nextX, nextY)
      }

      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
      document.body.classList.add('dragging')
    },
    [focus, move, win.id, win.maximized],
  )

  const beginResize = useCallback(
    (event: React.PointerEvent<HTMLElement>, edge: Edge) => {
      if (event.button !== 0 || win.maximized) return
      const el = ref.current
      if (!el) return
      event.preventDefault()
      event.stopPropagation()
      focus(win.id)

      const startX = event.clientX
      const startY = event.clientY
      const rect = { x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight }
      let next = { ...rect }
      let frame = 0

      const onMove = (e: PointerEvent) => {
        const dx = e.clientX - startX
        const dy = e.clientY - startY
        let { x, y, width, height } = rect

        if (edge.includes('e')) width = Math.max(spec.minWidth, rect.width + dx)
        if (edge.includes('s')) height = Math.max(spec.minHeight, rect.height + dy)
        if (edge.includes('w')) {
          width = Math.max(spec.minWidth, rect.width - dx)
          x = rect.x + (rect.width - width)
        }
        if (edge.includes('n')) {
          height = Math.max(spec.minHeight, rect.height - dy)
          y = rect.y + (rect.height - height)
        }

        next = { x, y, width, height }
        if (frame) return
        frame = requestAnimationFrame(() => {
          frame = 0
          el.style.left = `${x}px`
          el.style.top = `${y}px`
          el.style.width = `${width}px`
          el.style.height = `${height}px`
        })
      }

      const onUp = () => {
        if (frame) cancelAnimationFrame(frame)
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
        document.body.classList.remove('dragging')
        setRect(win.id, next)
      }

      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
      document.body.classList.add('dragging')
    },
    [focus, setRect, spec.minHeight, spec.minWidth, win.id, win.maximized],
  )

  const style: React.CSSProperties = win.maximized
    ? { left: 0, top: 0, width: '100%', height: '100%', zIndex: win.z }
    : {
        left: win.x,
        top: win.y,
        zIndex: win.z,
        ...(win.width === null ? {} : { width: win.width }),
        ...(win.height === null ? {} : { height: win.height }),
      }

  const className = [
    'window',
    active ? 'window--active' : 'window--inactive',
    win.maximized ? 'window--maximized' : '',
    win.minimized ? 'window--minimized' : '',
    win.fresh ? 'window--opening' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      ref={ref}
      className={className}
      style={style}
      role="dialog"
      aria-label={win.title}
      aria-modal={false}
      onPointerDownCapture={() => focus(win.id)}
    >
      <div
        className="titlebar"
        onPointerDown={beginDrag}
        onDoubleClick={() => spec.resizable && toggleMaximize(win.id)}
      >
        <Icon name={win.icon} size={16} className="titlebar__icon" />
        <span className="titlebar__text">{win.title}</span>
        <div className="titlebar__buttons">
          <button
            type="button"
            className="caption-btn caption-btn--min"
            onClick={() => minimize(win.id)}
            aria-label={`Minimize ${win.title}`}
            title="Minimize"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" className="caption-btn__glyph">
              <path d="M2 8h6" />
            </svg>
          </button>
          <button
            type="button"
            className="caption-btn caption-btn--max"
            onClick={() => toggleMaximize(win.id)}
            disabled={!spec.resizable}
            aria-label={win.maximized ? `Restore ${win.title}` : `Maximize ${win.title}`}
            title={win.maximized ? 'Restore' : 'Maximize'}
          >
            {win.maximized ? (
              <svg width="10" height="10" viewBox="0 0 10 10" className="caption-btn__glyph">
                <path d="M1 4h5v5H1z" strokeWidth="1.6" />
                <path d="M3.5 2h5v5" strokeWidth="1.6" />
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 10 10" className="caption-btn__glyph">
                <path d="M1.5 1.5h7v7h-7z" strokeWidth="1.5" />
                <path d="M1.5 2.6h7" strokeWidth="1.5" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="caption-btn caption-btn--close"
            onClick={() => close(win.id)}
            aria-label={`Close ${win.title}`}
            title="Close"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" className="caption-btn__glyph">
              <path d="M2 2l6 6M8 2l-6 6" />
            </svg>
          </button>
        </div>
      </div>

      <div className="window__body">{children}</div>

      {spec.resizable && !win.maximized
        ? EDGES.map((edge) => (
            <div
              key={edge}
              className={`window__resize window__resize--${edge}`}
              onPointerDown={(e) => beginResize(e, edge)}
            />
          ))
        : null}
    </div>
  )
}
