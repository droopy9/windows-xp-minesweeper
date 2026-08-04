import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/* ------------------------------------------------------------------ *
 * Modal dialog — Best Times, Custom Field, About.
 *
 * Rendered through a portal to <body>. A dialog is declared inside the
 * app that owns it, but `.window` sets `contain: paint`, which makes the
 * frame a containing block for fixed positioning *and* clips to it — so
 * a dialog left in place would be cropped to its own window.
 * ------------------------------------------------------------------ */

interface DialogProps {
  title: string
  onClose: () => void
  onConfirm?: () => void
  children: ReactNode
  buttons?: ReactNode
}

export function Dialog({ title, onClose, onConfirm, children, buttons }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Focus the first control so Escape/Enter/Tab all work immediately.
    const first = ref.current?.querySelector<HTMLElement>(
      'input, button:not(.caption-btn), [tabindex]:not([tabindex="-1"])',
    )
    first?.focus()
    if (first instanceof HTMLInputElement) first.select()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      } else if (e.key === 'Enter' && onConfirm) {
        e.stopPropagation()
        onConfirm()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose, onConfirm])

  return createPortal(
    <div className="dialog-layer">
      <div className="dialog-layer__scrim" onPointerDown={onClose} />
      <div className="dialog" ref={ref} role="dialog" aria-modal="true" aria-label={title}>
        <div className="titlebar">
          <span className="titlebar__text">{title}</span>
          <div className="titlebar__buttons">
            <button
              type="button"
              className="caption-btn caption-btn--close"
              onClick={onClose}
              aria-label="Close"
              title="Close"
            >
              <svg width="10" height="10" viewBox="0 0 10 10" className="caption-btn__glyph">
                <path d="M2 2l6 6M8 2l-6 6" />
              </svg>
            </button>
          </div>
        </div>
        <div className="dialog__content">{children}</div>
        <div className="dialog__buttons">
          {buttons ?? (
            <button type="button" className="xp-button" onClick={onClose}>
              OK
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
