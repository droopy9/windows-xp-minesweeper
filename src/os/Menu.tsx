import { useEffect, useRef, useState } from 'react'

/* ------------------------------------------------------------------ *
 * Menu bar
 *
 * Windows behaviour: the first click opens a menu, after which moving
 * across the bar switches menus without another click. Clicking the
 * open title again, pressing Escape, or clicking anywhere else closes.
 * ------------------------------------------------------------------ */

export type MenuEntry =
  | {
      type: 'item'
      label: string
      accel?: string
      checked?: boolean
      disabled?: boolean
      onSelect: () => void
    }
  | { type: 'separator' }

export interface MenuDef {
  label: string
  items: MenuEntry[]
}

export function MenuBar({ menus }: { menus: MenuDef[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (openIndex === null) return

    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpenIndex(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenIndex(null)
    }

    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [openIndex])

  return (
    <div className="menubar" ref={barRef} role="menubar">
      {menus.map((menu, i) => (
        <div key={menu.label} style={{ position: 'relative' }}>
          <button
            type="button"
            className="menubar__item"
            role="menuitem"
            aria-haspopup="true"
            aria-expanded={openIndex === i}
            onClick={() => setOpenIndex(openIndex === i ? null : i)}
            onPointerEnter={() => openIndex !== null && setOpenIndex(i)}
          >
            {menu.label}
          </button>

          {openIndex === i ? (
            <div className="menu-popup" role="menu" style={{ top: '100%', left: 0 }}>
              {menu.items.map((entry, j) =>
                entry.type === 'separator' ? (
                  <div key={`sep-${j}`} className="menu-popup__sep" role="separator" />
                ) : (
                  <button
                    key={entry.label}
                    type="button"
                    role="menuitemradio"
                    className="menu-popup__item"
                    aria-checked={entry.checked === true}
                    disabled={entry.disabled === true}
                    onClick={() => {
                      setOpenIndex(null)
                      entry.onSelect()
                    }}
                  >
                    <span>{entry.label}</span>
                    {entry.accel ? <span className="menu-popup__accel">{entry.accel}</span> : null}
                  </button>
                ),
              )}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}
