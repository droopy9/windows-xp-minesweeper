import { useEffect, useState } from 'react'
import { MenuBar, type MenuDef } from '../os/Menu'
import { useShell, type WindowInstance } from '../os/store'
import { DOCS, isDocId } from './filesystem'

/* ------------------------------------------------------------------ *
 * Notepad — a real editable text area behind an authentic menu bar.
 * ------------------------------------------------------------------ */

export function Notepad({ win }: { win: WindowInstance }) {
  const doc = win.arg !== null && isDocId(win.arg) ? DOCS[win.arg] : null
  const [text, setText] = useState(doc?.body ?? '')
  const [wrap, setWrap] = useState(true)
  const [dirty, setDirty] = useState(false)

  const setTitle = useShell((s) => s.setTitle)
  const close = useShell((s) => s.close)

  const name = doc?.name ?? 'Untitled'

  useEffect(() => {
    setTitle(win.id, `${dirty ? '*' : ''}${name} - Notepad`)
  }, [dirty, name, setTitle, win.id])

  const menus: MenuDef[] = [
    {
      label: 'File',
      items: [
        {
          type: 'item',
          label: 'New',
          accel: 'Ctrl+N',
          onSelect: () => {
            setText('')
            setDirty(false)
          },
        },
        {
          type: 'item',
          label: 'Revert',
          disabled: doc === null,
          onSelect: () => {
            setText(doc?.body ?? '')
            setDirty(false)
          },
        },
        { type: 'separator' },
        { type: 'item', label: 'Exit', onSelect: () => close(win.id) },
      ],
    },
    {
      label: 'Edit',
      items: [
        {
          type: 'item',
          label: 'Select All',
          accel: 'Ctrl+A',
          onSelect: () => {
            const el = document.getElementById(`np-${win.id}`)
            if (el instanceof HTMLTextAreaElement) {
              el.focus()
              el.select()
            }
          },
        },
        {
          type: 'item',
          label: 'Time/Date',
          accel: 'F5',
          onSelect: () => {
            setText((t) => `${t}${new Date().toLocaleString()}`)
            setDirty(true)
          },
        },
      ],
    },
    {
      label: 'Format',
      items: [
        {
          type: 'item',
          label: 'Word Wrap',
          checked: wrap,
          onSelect: () => setWrap((w) => !w),
        },
      ],
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <MenuBar menus={menus} />
      <textarea
        id={`np-${win.id}`}
        className="xp-scroll"
        value={text}
        wrap={wrap ? 'soft' : 'off'}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value)
          setDirty(true)
        }}
        aria-label={`${name} contents`}
        style={{
          flex: 1,
          minHeight: 0,
          margin: 0,
          padding: '2px 4px',
          border: '1px solid',
          borderColor: '#7f9db9 #d5dfe7 #d5dfe7 #7f9db9',
          background: '#fff',
          font: '12px/1.35 var(--font-mono)',
          resize: 'none',
          outline: 'none',
          whiteSpace: wrap ? 'pre-wrap' : 'pre',
          overflowWrap: wrap ? 'break-word' : 'normal',
          userSelect: 'text',
          WebkitUserSelect: 'text',
        }}
      />
    </div>
  )
}
