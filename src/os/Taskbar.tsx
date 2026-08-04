import { useEffect, useRef, useState } from 'react'
import { useShell } from './store'
import { Icon, WindowsFlagIcon } from '../art/icons'

/* ------------------------------------------------------------------ *
 * Taskbar — Start, quick launch, window buttons, tray clock.
 * ------------------------------------------------------------------ */

function useClock(): string {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    // Tick on the minute boundary rather than every second.
    let timer: number
    const schedule = () => {
      const next = 60_000 - (Date.now() % 60_000)
      timer = window.setTimeout(() => {
        setNow(new Date())
        schedule()
      }, next + 50)
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [])

  return now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

/* ------------------------------------------------------------------ *
 * Tray volume — the speaker opens the little slider flyout, as it did.
 * ------------------------------------------------------------------ */

function VolumeControl() {
  const volume = useShell((s) => s.volume)
  const muted = useShell((s) => s.muted)
  const setVolume = useShell((s) => s.setVolume)
  const setMuted = useShell((s) => s.setMuted)

  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const level = muted ? 0 : volume

  return (
    <div className="tray__volume" ref={ref}>
      <button
        type="button"
        className="tray__volume-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Volume ${Math.round(level * 100)}%${muted ? ', muted' : ''}`}
        title="Volume"
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 32 32" className="tray__icon" aria-hidden="true">
          <path
            d="M5 12.5h5.5L17 7v18l-6.5-5.5H5z"
            fill="#fff"
            stroke="#0e3d86"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {muted ? (
            <path d="M21 11l8 10M29 11l-8 10" stroke="#e04a2a" strokeWidth="2.6" strokeLinecap="round" />
          ) : (
            <g stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round">
              {level > 0.05 ? <path d="M20.5 12c1.7 2.4 1.7 5.6 0 8" /> : null}
              {level > 0.5 ? <path d="M24.4 9c3 4.2 3 9.8 0 14" /> : null}
            </g>
          )}
        </svg>
      </button>

      {open ? (
        <div className="volume-flyout" role="dialog" aria-label="Volume">
          <p className="volume-flyout__title">Volume</p>
          <input
            className="volume-flyout__slider"
            type="range"
            min={0}
            max={100}
            value={Math.round(volume * 100)}
            onChange={(e) => setVolume(Number(e.target.value) / 100)}
            aria-label="Volume level"
            /* Vertical, like the real flyout. */
            style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
          />
          <label className="volume-flyout__mute">
            <input
              type="checkbox"
              checked={muted}
              onChange={(e) => setMuted(e.target.checked)}
            />
            Mute
          </label>
        </div>
      ) : null}
    </div>
  )
}

export function Taskbar() {
  const windows = useShell((s) => s.windows)
  const activeId = useShell((s) => s.activeId)
  const startOpen = useShell((s) => s.startOpen)
  const setStartOpen = useShell((s) => s.setStartOpen)
  const toggleFromTaskbar = useShell((s) => s.toggleFromTaskbar)
  const open = useShell((s) => s.open)

  const clock = useClock()
  const today = new Date().toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  return (
    <div className="taskbar">
      <button
        type="button"
        className="start-button"
        aria-haspopup="menu"
        aria-expanded={startOpen}
        onClick={(e) => {
          e.stopPropagation()
          setStartOpen(!startOpen)
        }}
      >
        <WindowsFlagIcon size={19} className="start-button__flag" />
        start
      </button>

      <div className="quicklaunch">
        <button
          type="button"
          className="quicklaunch__btn"
          title="Internet Explorer"
          aria-label="Internet Explorer"
          onClick={() => open('browser')}
        >
          <Icon name="internet" size={16} />
        </button>
        <button
          type="button"
          className="quicklaunch__btn"
          title="Minesweeper"
          aria-label="Minesweeper"
          onClick={() => open('minesweeper')}
        >
          <Icon name="minesweeper" size={16} />
        </button>
        <button
          type="button"
          className="quicklaunch__btn"
          title="Winamp"
          aria-label="Winamp"
          onClick={() => open('winamp')}
        >
          <Icon name="winamp" size={16} />
        </button>
        <button
          type="button"
          className="quicklaunch__btn"
          title="ICQ"
          aria-label="ICQ"
          onClick={() => open('icq')}
        >
          <Icon name="icq" size={16} />
        </button>
      </div>

      <div className="tasklist">
        {windows.map((win) => (
          <button
            key={win.id}
            type="button"
            className="task-btn"
            data-active={!win.minimized && activeId === win.id}
            onClick={() => toggleFromTaskbar(win.id)}
            title={win.title}
          >
            <Icon name={win.icon} size={16} className="task-btn__icon" />
            <span className="task-btn__label">{win.title}</span>
          </button>
        ))}
      </div>

      <div className="tray">
        <Icon name="network" size={16} className="tray__icon" />
        <VolumeControl />
        <span className="tray__clock" title={today}>
          {clock}
        </span>
      </div>
    </div>
  )
}
