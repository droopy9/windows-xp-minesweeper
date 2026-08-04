/* ------------------------------------------------------------------ *
 * Minesweeper rules
 *
 * Pure, framework-free, and faithful to winmine.exe:
 *   - the field is not laid out until the first click, and that click is
 *     guaranteed not to be a mine (only the clicked square is excluded,
 *     exactly as the original does — not the whole 3x3 neighbourhood);
 *   - right-click cycles none -> flag -> question -> none;
 *   - chording a satisfied number opens every unflagged neighbour, and
 *     detonates if one of those flags was wrong;
 *   - a win auto-flags the remaining mines.
 * ------------------------------------------------------------------ */

export type Difficulty = 'beginner' | 'intermediate' | 'expert' | 'custom'

export interface BoardConfig {
  width: number
  height: number
  mines: number
}

export const PRESETS: Record<Exclude<Difficulty, 'custom'>, BoardConfig> = {
  beginner: { width: 9, height: 9, mines: 10 },
  intermediate: { width: 16, height: 16, mines: 40 },
  expert: { width: 30, height: 16, mines: 99 },
}

/** The original's Custom dialog limits, kept verbatim. */
export const CUSTOM_LIMITS = {
  minWidth: 9,
  maxWidth: 30,
  minHeight: 9,
  maxHeight: 24,
  minMines: 10,
} as const

export function clampConfig(input: BoardConfig): BoardConfig {
  const width = clamp(Math.floor(input.width), CUSTOM_LIMITS.minWidth, CUSTOM_LIMITS.maxWidth)
  const height = clamp(Math.floor(input.height), CUSTOM_LIMITS.minHeight, CUSTOM_LIMITS.maxHeight)
  // winmine caps the field at (w-1)*(h-1) mines so a board is always solvable-ish.
  const maxMines = (width - 1) * (height - 1)
  const mines = clamp(Math.floor(input.mines), CUSTOM_LIMITS.minMines, maxMines)
  return { width, height, mines }
}

function clamp(value: number, lo: number, hi: number): number {
  if (Number.isNaN(value)) return lo
  return Math.min(hi, Math.max(lo, value))
}

export type CellMark = 'none' | 'flag' | 'question'

export interface Cell {
  mine: boolean
  /** Number of mines in the eight surrounding squares. */
  adjacent: number
  revealed: boolean
  mark: CellMark
  /** True only for the single mine the player detonated. */
  exploded: boolean
}

export type GameStatus = 'ready' | 'playing' | 'won' | 'lost'

export interface GameState {
  config: BoardConfig
  cells: Cell[]
  status: GameStatus
  /** Flags placed, used for the counter. Questions do not count. */
  flags: number
  revealed: number
  /** False until the first click has seeded the minefield. */
  seeded: boolean
}

function emptyCell(): Cell {
  return { mine: false, adjacent: 0, revealed: false, mark: 'none', exploded: false }
}

export function createGame(config: BoardConfig): GameState {
  const size = config.width * config.height
  return {
    config,
    cells: Array.from({ length: size }, emptyCell),
    status: 'ready',
    flags: 0,
    revealed: 0,
    seeded: false,
  }
}

function cloneCells(cells: Cell[]): Cell[] {
  return cells.map((c) => ({ ...c }))
}

export function indexOf(config: BoardConfig, x: number, y: number): number {
  return y * config.width + x
}

export function coordsOf(config: BoardConfig, index: number): { x: number; y: number } {
  return { x: index % config.width, y: Math.floor(index / config.width) }
}

/** The up-to-eight neighbours of a square, clipped to the board. */
export function neighbours(config: BoardConfig, index: number): number[] {
  const { x, y } = coordsOf(config, index)
  const out: number[] = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= config.width || ny >= config.height) continue
      out.push(ny * config.width + nx)
    }
  }
  return out
}

/** Lays mines everywhere except `safeIndex`, then fills in the counts. */
function seed(state: GameState, safeIndex: number): void {
  const { config, cells } = state
  const total = config.width * config.height

  const candidates: number[] = []
  for (let i = 0; i < total; i++) {
    if (i !== safeIndex) candidates.push(i)
  }

  // Partial Fisher-Yates: we only need the first `mines` positions.
  const count = Math.min(config.mines, candidates.length)
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(Math.random() * (candidates.length - i))
    const a = candidates[i]
    const b = candidates[j]
    if (a === undefined || b === undefined) continue
    candidates[i] = b
    candidates[j] = a
  }

  for (let i = 0; i < count; i++) {
    const at = candidates[i]
    if (at === undefined) continue
    const cell = cells[at]
    if (cell) cell.mine = true
  }

  for (let i = 0; i < total; i++) {
    const cell = cells[i]
    if (!cell || cell.mine) continue
    let n = 0
    for (const nb of neighbours(config, i)) {
      if (cells[nb]?.mine) n++
    }
    cell.adjacent = n
  }

  state.seeded = true
}

/** Iterative flood fill outward from a zero-adjacency square. */
function floodReveal(state: GameState, start: number): void {
  const stack = [start]
  while (stack.length > 0) {
    const index = stack.pop()
    if (index === undefined) continue
    const cell = state.cells[index]
    if (!cell || cell.revealed || cell.mark === 'flag') continue

    cell.revealed = true
    cell.mark = 'none'
    state.revealed++

    if (cell.adjacent === 0 && !cell.mine) {
      for (const nb of neighbours(state.config, index)) {
        const n = state.cells[nb]
        if (n && !n.revealed && n.mark !== 'flag') stack.push(nb)
      }
    }
  }
}

function loseGame(state: GameState, detonated: number): void {
  state.status = 'lost'
  const hit = state.cells[detonated]
  if (hit) {
    hit.exploded = true
    hit.revealed = true
  }
  for (const cell of state.cells) {
    // Unflagged mines come into view; wrong flags are struck through.
    if (cell.mine && cell.mark !== 'flag') cell.revealed = true
  }
}

function checkWin(state: GameState): void {
  const total = state.config.width * state.config.height
  if (state.revealed !== total - state.config.mines) return

  state.status = 'won'
  // The original plants the remaining flags for you on a win.
  let flags = 0
  for (const cell of state.cells) {
    if (cell.mine) {
      cell.mark = 'flag'
      flags++
    } else if (cell.mark === 'flag') {
      cell.mark = 'none'
    }
  }
  state.flags = flags
}

function isOver(status: GameStatus): boolean {
  return status === 'won' || status === 'lost'
}

/** Left-click. Returns the same object when nothing could change. */
export function reveal(state: GameState, index: number): GameState {
  if (isOver(state.status)) return state
  const current = state.cells[index]
  if (!current || current.revealed || current.mark === 'flag') return state

  const next: GameState = { ...state, cells: cloneCells(state.cells) }
  if (!next.seeded) {
    seed(next, index)
    next.status = 'playing'
  }

  const cell = next.cells[index]
  if (!cell) return state

  if (cell.mine) {
    loseGame(next, index)
    return next
  }

  floodReveal(next, index)
  if (next.status === 'ready') next.status = 'playing'
  checkWin(next)
  return next
}

/** Right-click: none -> flag -> question -> none. */
export function cycleMark(state: GameState, index: number, allowQuestion: boolean): GameState {
  if (isOver(state.status)) return state
  const current = state.cells[index]
  if (!current || current.revealed) return state

  const next: GameState = { ...state, cells: cloneCells(state.cells) }
  const cell = next.cells[index]
  if (!cell) return state

  if (cell.mark === 'none') {
    cell.mark = 'flag'
    next.flags++
  } else if (cell.mark === 'flag') {
    cell.mark = allowQuestion ? 'question' : 'none'
    next.flags--
  } else {
    cell.mark = 'none'
  }

  if (next.status === 'ready') next.status = 'playing'
  return next
}

/** True when a chord on this square would actually do something. */
export function canChord(state: GameState, index: number): boolean {
  const cell = state.cells[index]
  if (!cell || !cell.revealed || cell.adjacent === 0) return false
  let flags = 0
  for (const nb of neighbours(state.config, index)) {
    if (state.cells[nb]?.mark === 'flag') flags++
  }
  return flags === cell.adjacent
}

/** Both-button click on a satisfied number. */
export function chord(state: GameState, index: number): GameState {
  if (isOver(state.status) || !canChord(state, index)) return state

  const targets = neighbours(state.config, index).filter((nb) => {
    const c = state.cells[nb]
    return c && !c.revealed && c.mark !== 'flag'
  })
  if (targets.length === 0) return state

  const next: GameState = { ...state, cells: cloneCells(state.cells) }

  // A wrong flag means one of these is live — open it and lose.
  const boom = targets.find((nb) => next.cells[nb]?.mine)
  if (boom !== undefined) {
    loseGame(next, boom)
    return next
  }

  for (const nb of targets) floodReveal(next, nb)
  checkWin(next)
  return next
}

/** Squares a chord preview should show as pressed. */
export function chordTargets(state: GameState, index: number): number[] {
  const cell = state.cells[index]
  if (!cell) return []
  const base = cell.revealed ? neighbours(state.config, index) : [index]
  return base.filter((nb) => {
    const c = state.cells[nb]
    return c && !c.revealed && c.mark !== 'flag'
  })
}

export function minesRemaining(state: GameState): number {
  return state.config.mines - state.flags
}

/* ------------------------------------------------------------------ *
 * Best times
 * ------------------------------------------------------------------ */

export interface BestTime {
  seconds: number
  name: string
}

export type BestTimes = Record<Exclude<Difficulty, 'custom'>, BestTime>

export const DEFAULT_BEST_TIMES: BestTimes = {
  beginner: { seconds: 999, name: 'Anonymous' },
  intermediate: { seconds: 999, name: 'Anonymous' },
  expert: { seconds: 999, name: 'Anonymous' },
}

const STORAGE_KEY = 'winmine.bestTimes'

export function loadBestTimes(): BestTimes {
  if (typeof localStorage === 'undefined') return DEFAULT_BEST_TIMES
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_BEST_TIMES
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_BEST_TIMES
    const record = parsed as Partial<Record<string, unknown>>
    const out = { ...DEFAULT_BEST_TIMES }
    for (const key of ['beginner', 'intermediate', 'expert'] as const) {
      const entry = record[key]
      if (typeof entry !== 'object' || entry === null) continue
      const { seconds, name } = entry as { seconds?: unknown; name?: unknown }
      if (typeof seconds === 'number' && Number.isFinite(seconds)) {
        out[key] = {
          seconds: clamp(seconds, 1, 999),
          name: typeof name === 'string' && name.trim() !== '' ? name : 'Anonymous',
        }
      }
    }
    return out
  } catch {
    // A corrupt entry should never stop the game from starting.
    return DEFAULT_BEST_TIMES
  }
}

export function saveBestTimes(times: BestTimes): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(times))
  } catch {
    // Private browsing: best times simply do not persist.
  }
}
