import { useCallback, useEffect, useState } from 'react'
import { Desktop } from './os/Desktop'
import { useShell } from './os/store'
import { connectDesktop } from './os/net'
import { isAppId } from './apps/manifest'

/* ------------------------------------------------------------------ *
 * Root — the desktop, and the one state that sits above it.
 * ------------------------------------------------------------------ */

export function App() {
  const [powered, setPowered] = useState(true)
  const closeAll = useShell((s) => s.closeAll)
  const setStartOpen = useShell((s) => s.setStartOpen)
  const open = useShell((s) => s.open)

  const shutDown = useCallback(() => {
    setStartOpen(false)
    closeAll()
    setPowered(false)
  }, [closeAll, setStartOpen])

  const powerOn = useCallback(() => {
    setPowered(true)
    // Boot straight into the reason anyone is here.
    open('minesweeper')
  }, [open])

  // One socket for the whole desktop — chat and the leaderboard share it.
  useEffect(() => {
    connectDesktop()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStartOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [setStartOpen])

  // ?app=minesweeper — a shareable link that lands with a window already
  // open, without giving up the desktop underneath it.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const requested = params.get('app')
    if (requested === null || !isAppId(requested)) return
    const arg = params.get('arg')
    open(requested, arg ?? undefined)
  }, [open])

  if (!powered) {
    return (
      <div className="shutdown">
        <div className="shutdown__inner">
          <h1 className="shutdown__title">It is now safe to turn off your computer.</h1>
          <p className="shutdown__sub">
            Windows has shut down. Everything you had open has been closed.
          </p>
          <button
            type="button"
            className="shutdown__power"
            onClick={powerOn}
            aria-label="Turn the computer back on"
            title="Turn on"
          >
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path
                d="M8.5 9.5a11 11 0 1 0 15 0"
                stroke="#fff"
                fill="none"
                strokeLinecap="round"
              />
              <path d="M16 4v11" stroke="#fff" strokeLinecap="round" />
            </svg>
          </button>
          <p className="shutdown__hint">Press the power button to start again.</p>
        </div>
      </div>
    )
  }

  return <Desktop onShutDown={shutDown} />
}
