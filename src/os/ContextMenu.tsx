import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/* ------------------------------------------------------------------ *
 * Right-click menus
 *
 * Portalled to <body> for the same reason dialogs are: `.window` sets
 * `contain: paint`, which would clip a menu opened inside one.
 * ------------------------------------------------------------------ */

export type MenuItem =
  | {
      kind: 'item'
      label: string
      accel?: string
      disabled?: boolean
      bold?: boolean
      checked?: boolean
      onSelect: () => void
    }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; items: MenuItem[]; disabled?: boolean }

export interface MenuRequest {
  x: number
  y: number
  items: MenuItem[]
}

const MENU_W = 210

function Panel({
  items,
  x,
  y,
  onClose,
  depth = 0,
}: {
  items: MenuItem[]
  x: number
  y: number
  onClose: () => void
  depth?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const [openSub, setOpenSub] = useState<number | null>(null)

  // Flip the panel back inside the viewport if it would overflow.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    let nx = x
    let ny = y
    if (x + rect.width > window.innerWidth - 4) nx = Math.max(4, x - rect.width)
    if (y + rect.height > window.innerHeight - 4) {
      ny = Math.max(4, window.innerHeight - rect.height - 4)
    }
    if (nx !== pos.x || ny !== pos.y) setPos({ x: nx, y: ny })
    // Only re-measure when the anchor moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y])

  return (
    <div
      ref={ref}
      className="menu-popup context-menu"
      role="menu"
      style={{ position: 'fixed', left: pos.x, top: pos.y, minWidth: MENU_W, zIndex: 9500 + depth }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) => {
        if (item.kind === 'separator') {
          return <div key={`sep-${i}`} className="menu-popup__sep" role="separator" />
        }

        if (item.kind === 'submenu') {
          return (
            <div key={item.label} style={{ position: 'relative' }}>
              <button
                type="button"
                role="menuitem"
                className="menu-popup__item"
                aria-haspopup="true"
                aria-expanded={openSub === i}
                disabled={item.disabled === true}
                onPointerEnter={() => setOpenSub(i)}
                onClick={() => setOpenSub(openSub === i ? null : i)}
              >
                <span>{item.label}</span>
                <span className="menu-popup__accel" aria-hidden="true">
                  ▸
                </span>
              </button>
              {openSub === i ? (
                <Panel
                  items={item.items}
                  x={pos.x + MENU_W - 6}
                  y={pos.y + i * 27}
                  onClose={onClose}
                  depth={depth + 1}
                />
              ) : null}
            </div>
          )
        }

        return (
          <button
            key={`${item.label}-${i}`}
            type="button"
            role="menuitem"
            className="menu-popup__item"
            disabled={item.disabled === true}
            aria-checked={item.checked === true}
            style={item.bold ? { fontWeight: 700 } : undefined}
            onPointerEnter={() => setOpenSub(null)}
            onClick={() => {
              onClose()
              item.onSelect()
            }}
          >
            <span>{item.label}</span>
            {item.accel ? <span className="menu-popup__accel">{item.accel}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

export function ContextMenu({ request, onClose }: { request: MenuRequest; onClose: () => void }) {
  useEffect(() => {
    const dismiss = (e: Event) => {
      // A click inside the menu is handled by the item itself.
      if (e.target instanceof Element && e.target.closest('.context-menu')) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    // Capture so it fires before app handlers move focus around.
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('contextmenu', dismiss, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('contextmenu', dismiss, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return createPortal(
    <Panel items={request.items} x={request.x} y={request.y} onClose={onClose} />,
    document.body,
  )
}

/** Owns the open/closed state for one menu host. */
export function useContextMenu() {
  const [request, setRequest] = useState<MenuRequest | null>(null)

  const open = useCallback((event: React.MouseEvent, items: MenuItem[]) => {
    event.preventDefault()
    event.stopPropagation()
    if (items.length === 0) return
    setRequest({ x: event.clientX, y: event.clientY, items })
  }, [])

  const close = useCallback(() => setRequest(null), [])

  const node = request ? <ContextMenu request={request} onClose={close} /> : null

  return { open, close, node }
}
