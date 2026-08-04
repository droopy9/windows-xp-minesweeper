import { create } from 'zustand'
import { APPS, type AppId } from '../apps/manifest'
import type { IconName } from '../art/icons'

/* ------------------------------------------------------------------ *
 * Shell state — windows, z-order, the Start menu.
 * ------------------------------------------------------------------ */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface WindowInstance {
  id: string
  appId: AppId
  title: string
  icon: IconName
  /** App-specific launch argument: a folder id, a document id, a URL. */
  arg: string | null
  x: number
  y: number
  /** null on both axes means the frame hugs its content. */
  width: number | null
  height: number | null
  minimized: boolean
  maximized: boolean
  /** Geometry to return to when un-maximising. */
  restore: Rect | null
  z: number
  /** Drives the open animation for one frame only. */
  fresh: boolean
}

interface ShellState {
  windows: WindowInstance[]
  activeId: string | null
  startOpen: boolean
  nextZ: number
  seq: number

  /** System volume, 0..1. Winamp multiplies its own slider by this. */
  volume: number
  muted: boolean
  setVolume: (volume: number) => void
  setMuted: (muted: boolean) => void

  open: (appId: AppId, arg?: string, title?: string) => void
  close: (id: string) => void
  focus: (id: string) => void
  minimize: (id: string) => void
  /** Taskbar behaviour: focus, or minimise if already frontmost. */
  toggleFromTaskbar: (id: string) => void
  toggleMaximize: (id: string) => void
  move: (id: string, x: number, y: number) => void
  setRect: (id: string, rect: Rect) => void
  setTitle: (id: string, title: string) => void
  clearFresh: (id: string) => void
  setStartOpen: (open: boolean) => void
  closeAll: () => void
}

const CASCADE_STEP = 26
const CASCADE_ORIGIN = { x: 96, y: 48 }

/** Keeps a new window fully on screen, cascading until it would spill. */
function placeWindow(seq: number, width: number | null, height: number | null) {
  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight
  const w = width ?? 320
  const h = height ?? 300

  // Narrow viewports get a near-fullscreen window rather than a cascade.
  if (vw < 720) {
    return {
      x: Math.max(2, Math.round((vw - Math.min(w, vw - 8)) / 2)),
      y: 8,
    }
  }

  const slot = seq % 8
  let x = CASCADE_ORIGIN.x + slot * CASCADE_STEP
  let y = CASCADE_ORIGIN.y + slot * CASCADE_STEP

  x = Math.min(x, Math.max(8, vw - w - 16))
  y = Math.min(y, Math.max(8, vh - h - 64))
  return { x: Math.max(4, x), y: Math.max(4, y) }
}

export const useShell = create<ShellState>((set, get) => ({
  windows: [],
  activeId: null,
  startOpen: false,
  nextZ: 10,
  seq: 0,

  volume: 0.8,
  muted: false,
  setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)), muted: false }),
  setMuted: (muted) => set({ muted }),

  open: (appId, arg, title) => {
    const spec = APPS[appId]
    const state = get()

    if (spec.singleInstance) {
      const existing = state.windows.find((w) => w.appId === appId && w.arg === (arg ?? null))
      if (existing) {
        get().focus(existing.id)
        set({ startOpen: false })
        return
      }
    }

    const { x, y } = placeWindow(state.seq, spec.width, spec.height)
    const z = state.nextZ + 1
    const id = `${appId}-${state.seq}`

    const instance: WindowInstance = {
      id,
      appId,
      title: title ?? spec.title,
      icon: spec.icon,
      arg: arg ?? null,
      x,
      y,
      width: spec.width,
      height: spec.height,
      minimized: false,
      maximized: false,
      restore: null,
      z,
      fresh: true,
    }

    set({
      windows: [...state.windows, instance],
      activeId: id,
      nextZ: z,
      seq: state.seq + 1,
      startOpen: false,
    })
  },

  close: (id) =>
    set((s) => {
      const windows = s.windows.filter((w) => w.id !== id)
      // Focus falls to whatever is now topmost and still visible.
      const next = windows
        .filter((w) => !w.minimized)
        .reduce<WindowInstance | null>((top, w) => (!top || w.z > top.z ? w : top), null)
      return { windows, activeId: s.activeId === id ? (next?.id ?? null) : s.activeId }
    }),

  focus: (id) =>
    set((s) => {
      const target = s.windows.find((w) => w.id === id)
      if (!target) return s
      // Already frontmost and visible — nothing to reorder.
      if (s.activeId === id && !target.minimized) return s
      const z = s.nextZ + 1
      return {
        windows: s.windows.map((w) => (w.id === id ? { ...w, z, minimized: false } : w)),
        activeId: id,
        nextZ: z,
      }
    }),

  minimize: (id) =>
    set((s) => {
      const windows = s.windows.map((w) => (w.id === id ? { ...w, minimized: true } : w))
      const next = windows
        .filter((w) => !w.minimized)
        .reduce<WindowInstance | null>((top, w) => (!top || w.z > top.z ? w : top), null)
      return { windows, activeId: next?.id ?? null }
    }),

  toggleFromTaskbar: (id) => {
    const s = get()
    const target = s.windows.find((w) => w.id === id)
    if (!target) return
    if (!target.minimized && s.activeId === id) {
      s.minimize(id)
    } else {
      s.focus(id)
    }
  },

  toggleMaximize: (id) =>
    set((s) => ({
      windows: s.windows.map((w) => {
        if (w.id !== id) return w
        if (w.maximized) {
          const r = w.restore
          return {
            ...w,
            maximized: false,
            restore: null,
            x: r?.x ?? w.x,
            y: r?.y ?? w.y,
            width: r ? r.width : w.width,
            height: r ? r.height : w.height,
          }
        }
        return {
          ...w,
          maximized: true,
          restore: { x: w.x, y: w.y, width: w.width ?? 0, height: w.height ?? 0 },
        }
      }),
    })),

  move: (id, x, y) =>
    set((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, x, y } : w)) })),

  setRect: (id, rect) =>
    set((s) => ({
      windows: s.windows.map((w) =>
        w.id === id
          ? { ...w, x: rect.x, y: rect.y, width: rect.width, height: rect.height }
          : w,
      ),
    })),

  setTitle: (id, title) =>
    set((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, title } : w)) })),

  clearFresh: (id) =>
    set((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, fresh: false } : w)) })),

  setStartOpen: (startOpen) => set({ startOpen }),

  closeAll: () => set({ windows: [], activeId: null }),
}))
