import type { IconName } from '../art/icons'

/* ------------------------------------------------------------------ *
 * App manifest
 *
 * Metadata only — no React. The window store needs to know an app's
 * default geometry before the component that renders it is loaded, and
 * keeping those facts here avoids a cycle between store and registry.
 * ------------------------------------------------------------------ */

export type AppId =
  | 'minesweeper'
  | 'explorer'
  | 'notepad'
  | 'browser'
  | 'about'
  | 'paint'
  | 'winamp'
  | 'viewer'
  | 'icq'
  | 'pinball'

export interface AppSpec {
  title: string
  icon: IconName
  /** null means "size to content" — Minesweeper sizes to its board. */
  width: number | null
  height: number | null
  minWidth: number
  minHeight: number
  resizable: boolean
  /** Opening again focuses the existing window instead of stacking one. */
  singleInstance: boolean
}

export function isAppId(value: string): value is AppId {
  return value in APPS
}

export const APPS: Record<AppId, AppSpec> = {
  minesweeper: {
    title: 'Minesweeper',
    icon: 'minesweeper',
    width: null,
    height: null,
    minWidth: 0,
    minHeight: 0,
    resizable: false,
    singleInstance: true,
  },
  explorer: {
    title: 'My Computer',
    icon: 'myComputer',
    width: 780,
    height: 560,
    minWidth: 380,
    minHeight: 280,
    resizable: true,
    singleInstance: false,
  },
  notepad: {
    title: 'Untitled - Notepad',
    icon: 'notepad',
    width: 660,
    height: 500,
    minWidth: 340,
    minHeight: 240,
    resizable: true,
    singleInstance: false,
  },
  browser: {
    title: 'Internet Explorer',
    icon: 'internet',
    width: 940,
    height: 660,
    minWidth: 420,
    minHeight: 320,
    resizable: true,
    singleInstance: true,
  },
  about: {
    title: 'About',
    icon: 'help',
    width: 540,
    height: 400,
    minWidth: 340,
    minHeight: 260,
    resizable: true,
    singleInstance: true,
  },
  paint: {
    title: 'untitled - Paint',
    icon: 'paint',
    width: 880,
    height: 660,
    minWidth: 520,
    minHeight: 400,
    resizable: true,
    singleInstance: false,
  },
  winamp: {
    title: 'Winamp',
    icon: 'winamp',
    width: null,
    height: null,
    minWidth: 0,
    minHeight: 0,
    resizable: false,
    singleInstance: true,
  },
  viewer: {
    title: 'Windows Picture and Fax Viewer',
    icon: 'picture',
    width: 820,
    height: 640,
    minWidth: 380,
    minHeight: 300,
    resizable: true,
    singleInstance: false,
  },
  pinball: {
    title: '3D Pinball for Windows - Space Cadet',
    icon: 'pinball',
    width: 380,
    height: 700,
    minWidth: 260,
    minHeight: 360,
    resizable: true,
    singleInstance: true,
  },
  icq: {
    title: 'ICQ',
    icon: 'icq',
    width: 760,
    height: 560,
    minWidth: 420,
    minHeight: 340,
    resizable: true,
    singleInstance: true,
  },
}
