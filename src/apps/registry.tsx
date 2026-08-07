import type { WindowInstance } from '../os/store'
import { Minesweeper } from './minesweeper/Minesweeper'
import { Pinball } from './pinball/Pinball'
import { Explorer } from './Explorer'
import { Notepad } from './Notepad'
import { Browser } from './Browser'
import { Paint } from './Paint'
import { Winamp } from './Winamp'
import { Viewer } from './Viewer'
import { Icq } from './Icq'
import { WindowsFlagIcon } from '../art/icons'

/* ------------------------------------------------------------------ *
 * Maps a window to the component that fills it.
 * ------------------------------------------------------------------ */

export function AppView({ win }: { win: WindowInstance }) {
  switch (win.appId) {
    case 'minesweeper':
      return <Minesweeper />
    case 'pinball':
      return <Pinball win={win} />
    case 'explorer':
      return <Explorer win={win} />
    case 'notepad':
      return <Notepad win={win} />
    case 'browser':
      return <Browser />
    case 'paint':
      return <Paint win={win} />
    case 'winamp':
      return <Winamp />
    case 'viewer':
      return <Viewer win={win} />
    case 'icq':
      return <Icq />
    case 'about':
      return <About />
  }
}

function About() {
  return (
    <div
      style={{
        padding: 18,
        display: 'flex',
        gap: 14,
        alignItems: 'flex-start',
        fontSize: 11,
        lineHeight: 1.6,
      }}
    >
      <WindowsFlagIcon size={48} />
      <div>
        <p style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700 }}>
          Windows XP — browser edition
        </p>
        <p style={{ margin: '0 0 8px' }}>
          A desktop shell and a pixel-faithful Minesweeper, built with React, TypeScript and
          hand-written CSS. No emulator, no copied bitmaps: every icon is authored SVG and every
          game sprite is painted to a canvas at runtime.
        </p>
        <p style={{ margin: 0, color: '#4a4a44' }}>
          Not affiliated with Microsoft. Made for the fun of it.
        </p>
      </div>
    </div>
  )
}
