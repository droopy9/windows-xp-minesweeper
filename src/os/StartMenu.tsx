import { useEffect, useRef } from 'react'
import { useShell } from './store'
import { Icon } from '../art/icons'

/* ------------------------------------------------------------------ *
 * Start menu
 * ------------------------------------------------------------------ */

export function StartMenu({ onShutDown }: { onShutDown: () => void }) {
  const open = useShell((s) => s.open)
  const setStartOpen = useShell((s) => s.setStartOpen)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      // The Start button toggles itself; ignore clicks that land on it.
      if (ref.current?.contains(target)) return
      if ((target as HTMLElement).closest?.('.start-button')) return
      setStartOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStartOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [setStartOpen])

  return (
    <div className="startmenu" ref={ref} role="menu" aria-label="Start menu">
      <div className="startmenu__header">
        <div className="startmenu__avatar">
          <Icon name="windowsFlag" size={32} />
        </div>
        Owner
      </div>

      <div className="startmenu__cols">
        <div className="startmenu__col--left">
          <button
            type="button"
            role="menuitem"
            className="startmenu__item startmenu__item--bold"
            onClick={() => open('browser')}
          >
            <Icon name="internet" size={24} />
            <span>
              Internet
              <span className="startmenu__sub">Internet Explorer</span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item startmenu__item--bold"
            onClick={() => open('notepad', 'readme')}
          >
            <Icon name="notepad" size={24} />
            <span>
              Notepad
              <span className="startmenu__sub">readme.txt</span>
            </span>
          </button>

          <div className="startmenu__sep" />

          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('minesweeper')}
          >
            <Icon name="minesweeper" size={24} />
            Minesweeper
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('pinball')}
          >
            <Icon name="pinball" size={24} />
            3D Pinball
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('winamp')}
          >
            <Icon name="winamp" size={24} />
            Winamp
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('paint')}
          >
            <Icon name="paint" size={24} />
            Paint
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('icq')}
          >
            <Icon name="icq" size={24} />
            ICQ
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('explorer', 'programFiles')}
          >
            <Icon name="folder" size={24} />
            All Programs
          </button>
        </div>

        <div className="startmenu__col--right">
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('explorer', 'myDocuments')}
          >
            <Icon name="myDocuments" size={22} />
            My Documents
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('explorer', 'myPictures')}
          >
            <Icon name="picture" size={22} />
            My Pictures
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('explorer', 'myMusic')}
          >
            <Icon name="winamp" size={22} />
            My Music
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('explorer', 'myComputer')}
          >
            <Icon name="myComputer" size={22} />
            My Computer
          </button>

          <div className="startmenu__sep" />

          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('about')}
          >
            <Icon name="help" size={22} />
            Help and Support
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('explorer', 'cDrive')}
          >
            <Icon name="search" size={22} />
            Search
          </button>
          <button
            type="button"
            role="menuitem"
            className="startmenu__item"
            onClick={() => open('notepad', 'boot')}
          >
            <Icon name="run" size={22} />
            Run...
          </button>
        </div>
      </div>

      <div className="startmenu__footer">
        <button
          type="button"
          role="menuitem"
          className="startmenu__footer-btn"
          onClick={() => setStartOpen(false)}
        >
          <Icon name="logOff" size={18} />
          Log Off
        </button>
        <button
          type="button"
          role="menuitem"
          className="startmenu__footer-btn"
          onClick={onShutDown}
        >
          <Icon name="shutDown" size={18} />
          Turn Off Computer
        </button>
      </div>
    </div>
  )
}
