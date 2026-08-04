import { useCallback, useEffect, useState } from 'react'
import { useShell, type WindowInstance } from '../os/store'
import { useContextMenu, type MenuItem } from '../os/ContextMenu'
import { useCoarsePointer } from '../os/usePointer'
import { Icon } from '../art/icons'
import { FOLDERS, isFolderId, type FolderId, type FsEntry } from './filesystem'
import './explorer.css'

/* ------------------------------------------------------------------ *
 * Explorer
 *
 * Folders navigate inside the window and keep a back stack; programs
 * and documents launch into windows of their own.
 * ------------------------------------------------------------------ */

export function Explorer({ win }: { win: WindowInstance }) {
  const start: FolderId = win.arg !== null && isFolderId(win.arg) ? win.arg : 'myComputer'

  const [history, setHistory] = useState<FolderId[]>([start])
  const [cursor, setCursor] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)

  const open = useShell((s) => s.open)
  const setTitle = useShell((s) => s.setTitle)
  const coarse = useCoarsePointer()
  const menu = useContextMenu()

  const current = history[cursor] ?? 'myComputer'
  const folder = FOLDERS[current]

  useEffect(() => {
    setTitle(win.id, folder.title)
  }, [folder.title, setTitle, win.id])

  const navigate = useCallback(
    (next: FolderId) => {
      setHistory((h) => [...h.slice(0, cursor + 1), next])
      setCursor((c) => c + 1)
      setSelected(null)
    },
    [cursor],
  )

  const launch = useCallback(
    (entry: FsEntry) => {
      if (entry.kind === 'folder') {
        navigate(entry.folder)
      } else if (entry.kind === 'app') {
        open(entry.app, entry.arg)
      } else if (entry.kind === 'picture') {
        open('viewer', entry.picture)
      } else {
        open('notepad', entry.doc)
      }
    },
    [navigate, open],
  )

  const entryMenu = useCallback(
    (entry: FsEntry): MenuItem[] => [
      { kind: 'item', label: 'Open', bold: true, onSelect: () => launch(entry) },
      ...(entry.kind === 'folder'
        ? [{ kind: 'item' as const, label: 'Explore', onSelect: () => launch(entry) }]
        : []),
      { kind: 'separator' },
      { kind: 'item', label: 'Cut', disabled: true, onSelect: () => {} },
      { kind: 'item', label: 'Copy', disabled: true, onSelect: () => {} },
      { kind: 'separator' },
      { kind: 'item', label: 'Delete', disabled: true, onSelect: () => {} },
      { kind: 'item', label: 'Rename', disabled: true, onSelect: () => {} },
    ],
    [launch],
  )

  const paneMenu = useCallback(
    (): MenuItem[] => [
      {
        kind: 'item',
        label: 'Up One Level',
        disabled: folder.parent === null,
        onSelect: () => folder.parent && navigate(folder.parent),
      },
      { kind: 'item', label: 'Refresh', onSelect: () => setSelected(null) },
      { kind: 'separator' },
      { kind: 'item', label: 'Paste', disabled: true, onSelect: () => {} },
    ],
    [folder.parent, navigate],
  )

  const canBack = cursor > 0
  const canForward = cursor < history.length - 1
  const parent = folder.parent

  return (
    <div className="explorer">
      <div className="explorer__toolbar">
        <button
          type="button"
          className="explorer__tool"
          disabled={!canBack}
          onClick={() => {
            setCursor((c) => Math.max(0, c - 1))
            setSelected(null)
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10 3 5 8l5 5z" fill={canBack ? '#1f7a1f' : '#a4a49a'} />
          </svg>
          Back
        </button>
        <button
          type="button"
          className="explorer__tool"
          disabled={!canForward}
          onClick={() => {
            setCursor((c) => Math.min(history.length - 1, c + 1))
            setSelected(null)
          }}
          aria-label="Forward"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M6 3l5 5-5 5z" fill={canForward ? '#1f7a1f' : '#a4a49a'} />
          </svg>
        </button>
        <div className="explorer__tool-sep" />
        <button
          type="button"
          className="explorer__tool"
          disabled={parent === null}
          onClick={() => parent && navigate(parent)}
          aria-label="Up one level"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3l5 5H10v5H6V8H3z" fill={parent ? '#c8a02c' : '#a4a49a'} />
          </svg>
          Up
        </button>
      </div>

      <div className="explorer__address">
        <span className="explorer__address-label">Address</span>
        <div className="explorer__address-field">
          <Icon name={folder.icon} size={16} />
          <span>{folder.path}</span>
        </div>
      </div>

      <div className="explorer__body">
        <div className="explorer__pane">
          <div className="explorer__card">
            <div className="explorer__card-head">System Tasks</div>
            <div className="explorer__card-body">
              <button
                type="button"
                className="explorer__link"
                onClick={() => navigate('myComputer')}
              >
                <Icon name="myComputer" size={16} />
                My Computer
              </button>
              <button
                type="button"
                className="explorer__link"
                onClick={() => navigate('myDocuments')}
              >
                <Icon name="myDocuments" size={16} />
                My Documents
              </button>
              <button
                type="button"
                className="explorer__link"
                onClick={() => open('minesweeper')}
              >
                <Icon name="minesweeper" size={16} />
                Play Minesweeper
              </button>
            </div>
          </div>

          <div className="explorer__card">
            <div className="explorer__card-head">Details</div>
            <div className="explorer__card-body">
              <div style={{ fontWeight: 700 }}>{folder.title}</div>
              <div style={{ color: '#4a4a44' }}>
                {folder.entries.length === 0
                  ? 'Empty'
                  : `${folder.entries.length} object${folder.entries.length === 1 ? '' : 's'}`}
              </div>
            </div>
          </div>
        </div>

        <div
          className="explorer__files xp-scroll"
          onContextMenu={(e) => {
            if (e.target !== e.currentTarget) return
            menu.open(e, paneMenu())
          }}
        >
          {folder.entries.length === 0 ? (
            <p className="explorer__empty">This folder is empty.</p>
          ) : (
            folder.entries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="explorer__item"
                data-selected={selected === entry.id}
                onClick={() => {
                  setSelected(entry.id)
                  if (coarse) launch(entry)
                }}
                onDoubleClick={() => launch(entry)}
                onContextMenu={(e) => {
                  setSelected(entry.id)
                  menu.open(e, entryMenu(entry))
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') launch(entry)
                }}
              >
                <Icon name={entry.icon} size={32} />
                <span>{entry.name}</span>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="statusbar">
        <div className="statusbar__pane statusbar__pane--grow">
          {folder.entries.length} object{folder.entries.length === 1 ? '' : 's'}
        </div>
        <div className="statusbar__pane">My Computer</div>
      </div>

      {menu.node}
    </div>
  )
}
