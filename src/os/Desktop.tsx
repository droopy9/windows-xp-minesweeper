import { useCallback, useMemo, useState } from 'react'
import { useShell } from './store'
import { Window } from './Window'
import { Taskbar } from './Taskbar'
import { StartMenu } from './StartMenu'
import { Leaderboard } from './Leaderboard'
import { Ticker } from './Ticker'
import { Dialog } from './Dialog'
import { useContextMenu, type MenuItem } from './ContextMenu'
import { useCoarsePointer } from './usePointer'
import { useNet } from './net'
import { AppView } from '../apps/registry'
import { Icon, type IconName } from '../art/icons'
import type { AppId } from '../apps/manifest'

/* ------------------------------------------------------------------ *
 * The desktop: wallpaper, icons, every open window, the leaderboard
 * note, and the taskbar.
 * ------------------------------------------------------------------ */

interface Shortcut {
  id: string
  label: string
  icon: IconName
  app: AppId
  arg?: string
  /** Rough file-type grouping, used by Arrange Icons By ▸ Type. */
  kind: 'system' | 'program' | 'folder' | 'document'
}

const SHORTCUTS: Shortcut[] = [
  {
    id: 'my-computer',
    label: 'My Computer',
    icon: 'myComputer',
    app: 'explorer',
    arg: 'myComputer',
    kind: 'system',
  },
  { id: 'minesweeper', label: 'Minesweeper', icon: 'minesweeper', app: 'minesweeper', kind: 'program' },
  { id: 'pinball', label: '3D Pinball', icon: 'pinball', app: 'pinball', kind: 'program' },
  { id: 'ie', label: 'Internet Explorer', icon: 'internet', app: 'browser', kind: 'program' },
  { id: 'winamp', label: 'Winamp', icon: 'winamp', app: 'winamp', kind: 'program' },
  { id: 'paint', label: 'Paint', icon: 'paint', app: 'paint', kind: 'program' },
  { id: 'icq', label: 'ICQ', icon: 'icq', app: 'icq', kind: 'program' },
  {
    id: 'my-documents',
    label: 'My Documents',
    icon: 'myDocuments',
    app: 'explorer',
    arg: 'myDocuments',
    kind: 'folder',
  },
  {
    id: 'my-pictures',
    label: 'My Pictures',
    icon: 'folder',
    app: 'explorer',
    arg: 'myPictures',
    kind: 'folder',
  },
  { id: 'games', label: 'Games', icon: 'folder', app: 'explorer', arg: 'games', kind: 'folder' },
  { id: 'notepad', label: 'Notepad', icon: 'notepad', app: 'notepad', kind: 'program' },
  {
    id: 'important',
    label: 'IMPORTANT READ ME!!!.txt',
    icon: 'textFile',
    app: 'notepad',
    arg: 'important',
    kind: 'document',
  },
]

/** Pinned to the corner rather than flowing with the grid. */
const RECYCLE_BIN: Shortcut = {
  id: 'recycle-bin',
  label: 'Recycle Bin',
  icon: 'recycleBin',
  app: 'explorer',
  arg: 'recycleBin',
  kind: 'system',
}

type SortKey = 'default' | 'name' | 'type'

const KIND_ORDER: Record<Shortcut['kind'], number> = {
  system: 0,
  program: 1,
  folder: 2,
  document: 3,
}

export function Desktop({ onShutDown }: { onShutDown: () => void }) {
  const windows = useShell((s) => s.windows)
  const activeId = useShell((s) => s.activeId)
  const startOpen = useShell((s) => s.startOpen)
  const setStartOpen = useShell((s) => s.setStartOpen)
  const open = useShell((s) => s.open)

  const [selected, setSelected] = useState<string | null>(null)
  const [sort, setSort] = useState<SortKey>('default')
  const [refreshKey, setRefreshKey] = useState(0)
  const [showNote, setShowNote] = useState(true)
  const [showTicker, setShowTicker] = useState(true)

  // Only an explicit "no" from the server hides the board. Unknown — an
  // older server, or none at all — leaves it where it has always been.
  const prizesOff = useNet((s) => s.prizes) === false
  const [properties, setProperties] = useState<Shortcut | 'desktop' | null>(null)

  const coarse = useCoarsePointer()
  const menu = useContextMenu()

  const launch = useCallback(
    (shortcut: Shortcut) => open(shortcut.app, shortcut.arg),
    [open],
  )

  const icons = useMemo(() => {
    const list = [...SHORTCUTS]
    if (sort === 'name') list.sort((a, b) => a.label.localeCompare(b.label))
    if (sort === 'type') {
      list.sort(
        (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.label.localeCompare(b.label),
      )
    }
    return list
  }, [sort])

  const clearSurface = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      // Only a click on bare wallpaper clears the selection.
      if (event.target !== event.currentTarget) return
      setSelected(null)
      if (startOpen) setStartOpen(false)
    },
    [setStartOpen, startOpen],
  )

  /* -- Menus ------------------------------------------------------- */

  const desktopMenu = useCallback(
    (): MenuItem[] => [
      {
        kind: 'submenu',
        label: 'Arrange Icons By',
        items: [
          { kind: 'item', label: 'Name', checked: sort === 'name', onSelect: () => setSort('name') },
          { kind: 'item', label: 'Type', checked: sort === 'type', onSelect: () => setSort('type') },
          { kind: 'separator' },
          {
            kind: 'item',
            label: 'Default',
            checked: sort === 'default',
            onSelect: () => setSort('default'),
          },
        ],
      },
      { kind: 'item', label: 'Refresh', onSelect: () => setRefreshKey((k) => k + 1) },
      { kind: 'separator' },
      { kind: 'item', label: 'Paste', disabled: true, onSelect: () => {} },
      { kind: 'item', label: 'Paste Shortcut', disabled: true, onSelect: () => {} },
      { kind: 'separator' },
      {
        kind: 'submenu',
        label: 'New',
        items: [
          { kind: 'item', label: 'Folder', disabled: true, onSelect: () => {} },
          { kind: 'separator' },
          { kind: 'item', label: 'Text Document', onSelect: () => open('notepad') },
          { kind: 'item', label: 'Bitmap Image', onSelect: () => open('paint') },
        ],
      },
      { kind: 'separator' },
      // No point offering to show a board this server is not running.
      ...(prizesOff
        ? []
        : ([
            {
              kind: 'item',
              label: showNote ? 'Hide prize leaderboard' : 'Show prize leaderboard',
              checked: showNote,
              onSelect: () => setShowNote((v) => !v),
            },
          ] as MenuItem[])),
      {
        kind: 'item',
        label: showTicker ? 'Hide token ticker' : 'Show token ticker',
        checked: showTicker,
        onSelect: () => setShowTicker((v) => !v),
      },
      { kind: 'separator' },
      { kind: 'item', label: 'Properties', onSelect: () => setProperties('desktop') },
    ],
    [open, prizesOff, showNote, showTicker, sort],
  )

  const iconMenu = useCallback(
    (shortcut: Shortcut): MenuItem[] => [
      { kind: 'item', label: 'Open', bold: true, onSelect: () => launch(shortcut) },
      ...(shortcut.kind === 'folder' || shortcut.kind === 'system'
        ? [
            {
              kind: 'item' as const,
              label: 'Explore',
              onSelect: () => open('explorer', shortcut.arg),
            },
          ]
        : []),
      { kind: 'separator' },
      { kind: 'item', label: 'Cut', disabled: true, onSelect: () => {} },
      { kind: 'item', label: 'Copy', disabled: true, onSelect: () => {} },
      { kind: 'separator' },
      { kind: 'item', label: 'Create Shortcut', disabled: true, onSelect: () => {} },
      { kind: 'item', label: 'Delete', disabled: true, onSelect: () => {} },
      { kind: 'item', label: 'Rename', disabled: true, onSelect: () => {} },
      { kind: 'separator' },
      { kind: 'item', label: 'Properties', onSelect: () => setProperties(shortcut) },
    ],
    [launch, open],
  )

  const renderIcon = (shortcut: Shortcut, corner = false) => (
    <button
      key={shortcut.id}
      type="button"
      className={`desk-icon${corner ? ' desk-icon--corner' : ''}`}
      data-selected={selected === shortcut.id}
      onClick={() => {
        setSelected(shortcut.id)
        if (coarse) launch(shortcut)
      }}
      onDoubleClick={() => launch(shortcut)}
      onContextMenu={(e) => {
        setSelected(shortcut.id)
        menu.open(e, iconMenu(shortcut))
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          launch(shortcut)
        }
      }}
    >
      <Icon name={shortcut.icon} size={44} className="desk-icon__img" />
      <span className="desk-icon__label">{shortcut.label}</span>
    </button>
  )

  return (
    <div className="desktop" style={{ ['--wallpaper' as string]: 'url(/wallpaper/bliss.jpg)' }}>
      <div
        className="desktop__surface"
        onPointerDown={clearSurface}
        onContextMenu={(e) => {
          if (e.target !== e.currentTarget) return
          setSelected(null)
          menu.open(e, desktopMenu())
        }}
      >
        <div
          className="icon-grid"
          key={refreshKey}
          onPointerDown={clearSurface}
          onContextMenu={(e) => {
            if (e.target !== e.currentTarget) return
            setSelected(null)
            menu.open(e, desktopMenu())
          }}
        >
          {icons.map((shortcut) => renderIcon(shortcut))}
        </div>

        {renderIcon(RECYCLE_BIN, true)}

        {showNote && !prizesOff ? <Leaderboard onClose={() => setShowNote(false)} /> : null}

        {showTicker ? <Ticker onClose={() => setShowTicker(false)} /> : null}

        {windows.map((win) => (
          <Window key={win.id} win={win} active={activeId === win.id}>
            <AppView win={win} />
          </Window>
        ))}
      </div>

      {startOpen ? <StartMenu onShutDown={onShutDown} /> : null}
      <Taskbar />

      {menu.node}

      <ScoreToast />

      {properties ? (
        <PropertiesDialog target={properties} onClose={() => setProperties(null)} />
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */

/** Confirms (or explains the rejection of) a leaderboard submission. */
function ScoreToast() {
  const notice = useNet((s) => s.scoreNotice)
  if (!notice) return null
  return (
    <div className="score-toast" role="status">
      {notice}
    </div>
  )
}

function PropertiesDialog({
  target,
  onClose,
}: {
  target: Shortcut | 'desktop'
  onClose: () => void
}) {
  if (target === 'desktop') {
    return (
      <Dialog title="Display Properties" onClose={onClose} onConfirm={onClose}>
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px' }}>
          <dt style={{ fontWeight: 700 }}>Theme</dt>
          <dd style={{ margin: 0 }}>Windows XP (Luna, blue)</dd>
          <dt style={{ fontWeight: 700 }}>Background</dt>
          <dd style={{ margin: 0 }}>Bliss — stretched</dd>
          <dt style={{ fontWeight: 700 }}>Resolution</dt>
          <dd style={{ margin: 0 }}>
            {window.innerWidth} × {window.innerHeight} pixels
          </dd>
          <dt style={{ fontWeight: 700 }}>Colour quality</dt>
          <dd style={{ margin: 0 }}>Highest (32 bit)</dd>
        </dl>
        <p style={{ margin: '12px 0 0', color: '#4a4a44' }}>
          Right-click the desktop to arrange icons, refresh, or hide the prize note.
        </p>
      </Dialog>
    )
  }

  return (
    <Dialog title={`${target.label} Properties`} onClose={onClose} onConfirm={onClose}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
        <Icon name={target.icon} size={44} />
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px' }}>
          <dt style={{ fontWeight: 700 }}>Name</dt>
          <dd style={{ margin: 0 }}>{target.label}</dd>
          <dt style={{ fontWeight: 700 }}>Type</dt>
          <dd style={{ margin: 0, textTransform: 'capitalize' }}>{target.kind}</dd>
          <dt style={{ fontWeight: 700 }}>Opens with</dt>
          <dd style={{ margin: 0 }}>{target.app}</dd>
          <dt style={{ fontWeight: 700 }}>Location</dt>
          <dd style={{ margin: 0 }}>Desktop</dd>
        </dl>
      </div>
    </Dialog>
  )
}
