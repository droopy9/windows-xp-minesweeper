import { useCallback, useEffect, useState } from 'react'
import { useShell, type WindowInstance } from '../os/store'
import { PICTURES, isPictureId, type PictureId } from './filesystem'

/* ------------------------------------------------------------------ *
 * Windows Picture and Fax Viewer
 * ------------------------------------------------------------------ */

const IDS = Object.keys(PICTURES) as PictureId[]

export function Viewer({ win }: { win: WindowInstance }) {
  const start = win.arg !== null && isPictureId(win.arg) ? IDS.indexOf(win.arg) : 0
  const [index, setIndex] = useState(start < 0 ? 0 : start)
  const [zoom, setZoom] = useState<'fit' | number>('fit')

  const setTitle = useShell((s) => s.setTitle)
  const id = IDS[index] ?? IDS[0]
  const picture = id ? PICTURES[id] : null

  useEffect(() => {
    if (picture) setTitle(win.id, `${picture.name} - Windows Picture and Fax Viewer`)
  }, [picture, setTitle, win.id])

  const step = useCallback(
    (delta: number) => {
      setIndex((i) => (i + delta + IDS.length) % IDS.length)
      setZoom('fit')
    },
    [],
  )

  if (!picture) return null

  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        background: '#5b5b5b',
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') step(-1)
        if (e.key === 'ArrowRight') step(1)
      }}
      tabIndex={0}
    >
      <div
        className="xp-scroll"
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          display: 'grid',
          placeItems: 'center',
          padding: 14,
        }}
      >
        <img
          src={picture.src}
          alt={picture.caption}
          style={
            zoom === 'fit'
              ? { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', boxShadow: '0 3px 14px rgb(0 0 0 / 0.5)' }
              : { width: `${zoom * 100}%`, maxWidth: 'none', boxShadow: '0 3px 14px rgb(0 0 0 / 0.5)' }
          }
        />
      </div>

      <div
        style={{
          flex: 'none',
          padding: '6px 10px',
          background: 'var(--surface-luna)',
          borderTop: '1px solid #b6b5a7',
          fontSize: 'var(--fs-ui)',
        }}
      >
        <p style={{ margin: '0 0 6px', textAlign: 'center' }}>{picture.caption}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="xp-button" onClick={() => step(-1)}>
            ◀ Previous
          </button>
          <button type="button" className="xp-button" onClick={() => step(1)}>
            Next ▶
          </button>
          <button
            type="button"
            className="xp-button"
            onClick={() => setZoom((z) => (z === 'fit' ? 1 : Math.min(4, z * 1.5)))}
          >
            Zoom In
          </button>
          <button
            type="button"
            className="xp-button"
            onClick={() => setZoom((z) => (z === 'fit' ? 1 : Math.max(0.25, z / 1.5)))}
          >
            Zoom Out
          </button>
          <button type="button" className="xp-button" onClick={() => setZoom('fit')}>
            Best Fit
          </button>
        </div>
      </div>

      <div className="statusbar">
        <div className="statusbar__pane statusbar__pane--grow">
          {index + 1} of {IDS.length} — {picture.name}
        </div>
        <div className="statusbar__pane">
          {zoom === 'fit' ? 'Best fit' : `${Math.round(zoom * 100)}%`}
        </div>
      </div>
    </div>
  )
}
