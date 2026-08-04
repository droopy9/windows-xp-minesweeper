import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MenuBar, type MenuDef } from '../../os/Menu'
import { Dialog } from '../../os/Dialog'
import { useNet } from '../../os/net'
import { getSprites } from './sprites'
import {
  CUSTOM_LIMITS,
  PRESETS,
  canChord,
  chord,
  chordTargets,
  clampConfig,
  createGame,
  cycleMark,
  loadBestTimes,
  minesRemaining,
  reveal,
  saveBestTimes,
  type BestTimes,
  type BoardConfig,
  type Difficulty,
  type GameState,
} from './engine'
import './minesweeper.css'

type FaceName = 'smile' | 'oh' | 'dead' | 'win'
type DialogName = 'best' | 'custom' | 'about' | 'help' | 'newBest' | null

/** Three characters, exactly as the LED display can show them. */
function formatCounter(value: number): string {
  if (value < 0) {
    const magnitude = Math.min(Math.abs(value), 99)
    return `-${String(magnitude).padStart(2, '0')}`
  }
  return String(Math.min(value, 999)).padStart(3, '0')
}

const DIFFICULTY_LABEL: Record<Exclude<Difficulty, 'custom'>, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  expert: 'Expert',
}

interface PressState {
  mode: 'none' | 'reveal' | 'chord'
  index: number | null
}

export function Minesweeper() {
  const sprites = useMemo(() => getSprites(), [])

  const [difficulty, setDifficulty] = useState<Difficulty>('beginner')
  const [config, setConfig] = useState<BoardConfig>(PRESETS.beginner)
  const [game, setGame] = useState<GameState>(() => createGame(PRESETS.beginner))
  const [marksEnabled, setMarksEnabled] = useState(true)
  const [seconds, setSeconds] = useState(0)
  const [pressed, setPressed] = useState<ReadonlySet<number>>(() => new Set())
  const [holding, setHolding] = useState(false)
  const [dialog, setDialog] = useState<DialogName>(null)
  const [bestTimes, setBestTimes] = useState<BestTimes>(loadBestTimes)
  const [scale, setScale] = useState(1)
  const [cursor, setCursor] = useState(0)
  const [customDraft, setCustomDraft] = useState<BoardConfig>(PRESETS.beginner)
  const [nameDraft, setNameDraft] = useState('Anonymous')

  const press = useRef<PressState>({ mode: 'none', index: null })
  const touchTimer = useRef<number | null>(null)
  const touchHandled = useRef(false)
  /** One leaderboard submission per finished game. */
  const posted = useRef(false)

  const postScore = useNet((s) => s.submitScore)

  const over = game.status === 'won' || game.status === 'lost'
  /** Custom boards keep no high score, so most score paths need this narrowed. */
  const scoreLevel = difficulty === 'custom' ? null : difficulty

  /* -- New game --------------------------------------------------- */

  const startGame = useCallback((next: BoardConfig) => {
    setGame(createGame(next))
    setConfig(next)
    setSeconds(0)
    setPressed(new Set())
    setHolding(false)
    setCursor(0)
    press.current = { mode: 'none', index: null }
    posted.current = false
  }, [])

  const newGame = useCallback(() => startGame(config), [config, startGame])

  const chooseDifficulty = useCallback(
    (level: Exclude<Difficulty, 'custom'>) => {
      setDifficulty(level)
      startGame(PRESETS[level])
    },
    [startGame],
  )

  /* -- Clock ------------------------------------------------------ */

  useEffect(() => {
    if (game.status !== 'playing') return
    const id = window.setInterval(() => {
      setSeconds((s) => Math.min(999, s + 1))
    }, 1000)
    return () => window.clearInterval(id)
  }, [game.status])

  /* -- Board scale: 1x for a mouse, 2x for a fingertip ------------ */

  useEffect(() => {
    const decide = () => {
      // The shell is drawn ~1.3x, so a native 16px board would look like a
      // postage stamp next to it. Double it whenever the screen can take
      // it — on touch that is also the only way the cells are tappable.
      const fits = config.width * 32 + 60 <= window.innerWidth
      setScale(fits ? 2 : 1)
    }
    decide()
    window.addEventListener('resize', decide)
    return () => window.removeEventListener('resize', decide)
  }, [config.width])

  /* -- Record a new best time ------------------------------------- */

  useEffect(() => {
    if (game.status !== 'won' || scoreLevel === null) return
    if (seconds <= 0 || seconds >= bestTimes[scoreLevel].seconds) return
    setNameDraft(bestTimes[scoreLevel].name)
    setDialog('newBest')
  }, [game.status, scoreLevel, seconds, bestTimes])

  // A win on a standard board goes to the prize leaderboard. Custom
  // boards are excluded: their times are not comparable to anyone's.
  useEffect(() => {
    if (game.status !== 'won' || scoreLevel === null || seconds <= 0) return
    if (posted.current) return
    posted.current = true
    postScore(scoreLevel, seconds)
  }, [game.status, scoreLevel, seconds, postScore])

  const commitBestTime = useCallback(() => {
    if (scoreLevel === null) return
    const name = nameDraft.trim() === '' ? 'Anonymous' : nameDraft.trim()
    const next: BestTimes = { ...bestTimes, [scoreLevel]: { seconds, name } }
    setBestTimes(next)
    saveBestTimes(next)
    setDialog('best')
  }, [bestTimes, scoreLevel, nameDraft, seconds])

  /* -- Applying a move -------------------------------------------- */

  const doReveal = useCallback((index: number) => {
    setGame((prev) => {
      const next = reveal(prev, index)
      // Entering play starts the clock at 001, like the original.
      if (prev.status === 'ready' && next.status === 'playing') setSeconds(1)
      return next
    })
  }, [])

  const doMark = useCallback(
    (index: number) => {
      setGame((prev) => {
        const next = cycleMark(prev, index, marksEnabled)
        if (prev.status === 'ready' && next.status === 'playing') setSeconds(1)
        return next
      })
    },
    [marksEnabled],
  )

  const doChord = useCallback((index: number) => {
    setGame((prev) => chord(prev, index))
  }, [])

  /* -- Pointer handling ------------------------------------------- */

  const indexFromEvent = useCallback((event: { target: EventTarget | null }): number | null => {
    const el = event.target instanceof HTMLElement ? event.target.closest('[data-index]') : null
    const raw = el?.getAttribute('data-index')
    if (raw === null || raw === undefined) return null
    const n = Number(raw)
    return Number.isInteger(n) ? n : null
  }, [])

  const previewFor = useCallback(
    (mode: PressState['mode'], index: number | null): ReadonlySet<number> => {
      if (index === null || mode === 'none') return new Set()
      if (mode === 'chord') return new Set(chordTargets(game, index))
      const cell = game.cells[index]
      if (!cell || cell.revealed || cell.mark === 'flag') return new Set()
      return new Set([index])
    },
    [game],
  )

  const clearPress = useCallback(() => {
    press.current = { mode: 'none', index: null }
    setPressed(new Set())
    setHolding(false)
  }, [])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (over) return
      const index = indexFromEvent(event)
      if (index === null) return

      if (event.pointerType === 'touch') {
        event.preventDefault()
        touchHandled.current = false
        press.current = { mode: 'reveal', index }
        setPressed(previewFor('reveal', index))
        setHolding(true)
        // Hold to flag — the only sane substitute for a right button.
        touchTimer.current = window.setTimeout(() => {
          touchHandled.current = true
          touchTimer.current = null
          doMark(index)
          clearPress()
        }, 400)
        return
      }

      const bothButtons = (event.buttons & 3) === 3
      let mode: PressState['mode']
      if (event.button === 1 || bothButtons) {
        mode = 'chord'
      } else if (event.button === 0) {
        mode = 'reveal'
      } else if (event.button === 2) {
        doMark(index)
        return
      } else {
        return
      }

      event.preventDefault()
      press.current = { mode, index }
      setPressed(previewFor(mode, index))
      setHolding(true)
    },
    [clearPress, doMark, indexFromEvent, over, previewFor],
  )

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const state = press.current
      if (state.mode === 'none') return

      const index = indexFromEvent(event)
      if (index === state.index) return

      // Sliding off the square you pressed cancels it, as in Windows.
      if (touchTimer.current !== null) {
        window.clearTimeout(touchTimer.current)
        touchTimer.current = null
      }
      press.current = { ...state, index }
      setPressed(previewFor(state.mode, index))
    },
    [indexFromEvent, previewFor],
  )

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const state = press.current
      if (state.mode === 'none') return

      if (event.pointerType === 'touch') {
        if (touchTimer.current !== null) {
          window.clearTimeout(touchTimer.current)
          touchTimer.current = null
        }
        const index = state.index
        clearPress()
        if (!touchHandled.current && index !== null) doReveal(index)
        return
      }

      const { mode, index } = state
      clearPress()
      if (index === null) return
      if (mode === 'chord') doChord(index)
      else if (mode === 'reveal') doReveal(index)
    },
    [clearPress, doChord, doReveal],
  )

  // Releasing the button outside the board must not leave cells stuck down.
  useEffect(() => {
    const onUp = () => {
      if (press.current.mode !== 'none') clearPress()
    }
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [clearPress])

  useEffect(
    () => () => {
      if (touchTimer.current !== null) window.clearTimeout(touchTimer.current)
    },
    [],
  )

  /* -- Keyboard --------------------------------------------------- */

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const { width, height } = config
      const total = width * height
      const key = event.key

      if (key === 'F2') {
        event.preventDefault()
        newGame()
        return
      }
      if (over) return

      let next = cursor
      if (key === 'ArrowLeft') next = cursor % width === 0 ? cursor : cursor - 1
      else if (key === 'ArrowRight') next = (cursor + 1) % width === 0 ? cursor : cursor + 1
      else if (key === 'ArrowUp') next = cursor - width < 0 ? cursor : cursor - width
      else if (key === 'ArrowDown') next = cursor + width >= total ? cursor : cursor + width
      else if (key === 'Enter' || key === ' ') {
        event.preventDefault()
        if (canChord(game, cursor)) doChord(cursor)
        else doReveal(cursor)
        return
      } else if (key === 'f' || key === 'F') {
        event.preventDefault()
        doMark(cursor)
        return
      } else {
        return
      }

      event.preventDefault()
      setCursor(next)
    },
    [config, cursor, doChord, doMark, doReveal, game, newGame, over],
  )

  /* -- Face ------------------------------------------------------- */

  const face: FaceName =
    game.status === 'won'
      ? 'win'
      : game.status === 'lost'
        ? 'dead'
        : holding && pressed.size > 0
          ? 'oh'
          : 'smile'

  /* -- Menus ------------------------------------------------------ */

  const menus: MenuDef[] = [
    {
      label: 'Game',
      items: [
        { type: 'item', label: 'New', accel: 'F2', onSelect: newGame },
        { type: 'separator' },
        {
          type: 'item',
          label: 'Beginner',
          checked: difficulty === 'beginner',
          onSelect: () => chooseDifficulty('beginner'),
        },
        {
          type: 'item',
          label: 'Intermediate',
          checked: difficulty === 'intermediate',
          onSelect: () => chooseDifficulty('intermediate'),
        },
        {
          type: 'item',
          label: 'Expert',
          checked: difficulty === 'expert',
          onSelect: () => chooseDifficulty('expert'),
        },
        {
          type: 'item',
          label: 'Custom...',
          checked: difficulty === 'custom',
          onSelect: () => {
            setCustomDraft(config)
            setDialog('custom')
          },
        },
        { type: 'separator' },
        {
          type: 'item',
          label: 'Marks (?)',
          checked: marksEnabled,
          onSelect: () => setMarksEnabled((m) => !m),
        },
        { type: 'separator' },
        { type: 'item', label: 'Best Times...', onSelect: () => setDialog('best') },
      ],
    },
    {
      label: 'Help',
      items: [
        { type: 'item', label: 'Contents', accel: 'F1', onSelect: () => setDialog('help') },
        { type: 'separator' },
        { type: 'item', label: 'About Minesweeper...', onSelect: () => setDialog('about') },
      ],
    },
  ]

  /* -- Cell rendering --------------------------------------------- */

  const renderCell = (index: number) => {
    const cell = game.cells[index]
    if (!cell) return null

    const cursorAttr = index === cursor ? 'true' : undefined
    // Deliberately not spread with `key` — React requires the key to be
    // written directly on the element.
    const common = {
      className: 'ms__cell',
      'data-index': index,
      'data-cursor': cursorAttr,
      role: 'gridcell' as const,
    }

    // A flag that turned out to be wrong: struck-through mine, flat cell.
    if (game.status === 'lost' && cell.mark === 'flag' && !cell.mine) {
      return (
        <div key={index} {...common} data-state="open" aria-label="Incorrect flag">
          <img className="pixelated" src={sprites.mineWrong} alt="" />
        </div>
      )
    }

    if (cell.revealed) {
      if (cell.mine) {
        return (
          <div key={index} {...common} data-state="open" aria-label="Mine">
            <img
              className="pixelated"
              src={cell.exploded ? sprites.mineHit : sprites.mine}
              alt=""
            />
          </div>
        )
      }
      return (
        <div
          key={index}
          {...common}
          data-state="open"
          data-n={cell.adjacent > 0 ? cell.adjacent : undefined}
          aria-label={cell.adjacent > 0 ? `${cell.adjacent}` : 'Empty'}
        >
          {cell.adjacent > 0 ? cell.adjacent : ''}
        </div>
      )
    }

    if (cell.mark === 'flag') {
      return (
        <div key={index} {...common} data-state="hidden" aria-label="Flagged">
          <img className="pixelated" src={sprites.flag} alt="" />
        </div>
      )
    }

    if (cell.mark === 'question') {
      return (
        <div
          key={index}
          {...common}
          data-state={pressed.has(index) ? 'press' : 'hidden'}
          aria-label="Question mark"
        >
          <img className="pixelated" src={sprites.question} alt="" />
        </div>
      )
    }

    return (
      <div
        key={index}
        {...common}
        data-state={pressed.has(index) ? 'press' : 'hidden'}
        aria-label="Covered square"
      />
    )
  }

  const counter = formatCounter(minesRemaining(game))
  const clock = formatCounter(seconds)

  return (
    <div className="ms" style={{ ['--ms-scale' as string]: scale }}>
      <MenuBar menus={menus} />

      <div className="ms__frame">
        <div className="ms__inner">
          <div className="ms__status">
            <div
              className="ms__counter"
              role="status"
              aria-live="off"
              aria-label={`${minesRemaining(game)} mines remaining`}
            >
              {counter.split('').map((glyph, i) => (
                <img
                  key={i}
                  className="ms__digit pixelated"
                  src={sprites.digits[glyph] ?? sprites.digits['0']}
                  alt=""
                />
              ))}
            </div>

            <button
              type="button"
              className="ms__face"
              onClick={newGame}
              aria-label="New game"
              title="New game"
            >
              <img className="pixelated" src={sprites.faces[face]} alt="" />
            </button>

            <div className="ms__counter" aria-label={`${seconds} seconds elapsed`}>
              {clock.split('').map((glyph, i) => (
                <img
                  key={i}
                  className="ms__digit pixelated"
                  src={sprites.digits[glyph] ?? sprites.digits['0']}
                  alt=""
                />
              ))}
            </div>
          </div>

          <div
            className="ms__board"
            style={{ ['--ms-cols' as string]: config.width }}
            role="grid"
            tabIndex={0}
            aria-label={`Minefield, ${config.width} by ${config.height}, ${config.mines} mines. Arrow keys to move, Enter to open, F to flag.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onKeyDown={onKeyDown}
            onContextMenu={(e) => e.preventDefault()}
          >
            {game.cells.map((_, index) => renderCell(index))}
          </div>
        </div>
      </div>

      {/* ---------------------------------------------------------- */}

      {dialog === 'best' ? (
        <Dialog
          title="Best Times"
          onClose={() => setDialog(null)}
          onConfirm={() => setDialog(null)}
          buttons={
            <>
              <button
                type="button"
                className="xp-button"
                onClick={() => {
                  const reset: BestTimes = {
                    beginner: { seconds: 999, name: 'Anonymous' },
                    intermediate: { seconds: 999, name: 'Anonymous' },
                    expert: { seconds: 999, name: 'Anonymous' },
                  }
                  setBestTimes(reset)
                  saveBestTimes(reset)
                }}
              >
                Reset Scores
              </button>
              <button type="button" className="xp-button" onClick={() => setDialog(null)}>
                OK
              </button>
            </>
          }
        >
          <div className="ms-best">
            {(['beginner', 'intermediate', 'expert'] as const).map((level) => (
              <BestTimeRow
                key={level}
                label={DIFFICULTY_LABEL[level]}
                seconds={bestTimes[level].seconds}
                name={bestTimes[level].name}
              />
            ))}
          </div>
        </Dialog>
      ) : null}

      {dialog === 'newBest' ? (
        <Dialog
          title="Congratulations"
          onClose={commitBestTime}
          onConfirm={commitBestTime}
          buttons={
            <button type="button" className="xp-button" onClick={commitBestTime}>
              OK
            </button>
          }
        >
          <p style={{ margin: '0 0 10px' }}>
            You have the fastest time for {scoreLevel ? DIFFICULTY_LABEL[scoreLevel] : ''} level.
            <br />
            Please enter your name.
          </p>
          <input
            className="xp-input"
            style={{ width: '100%' }}
            value={nameDraft}
            maxLength={32}
            onChange={(e) => setNameDraft(e.target.value)}
            aria-label="Your name"
          />
        </Dialog>
      ) : null}

      {dialog === 'custom' ? (
        <Dialog
          title="Custom Field"
          onClose={() => setDialog(null)}
          onConfirm={() => {
            const next = clampConfig(customDraft)
            setDifficulty('custom')
            startGame(next)
            setDialog(null)
          }}
          buttons={
            <>
              <button
                type="button"
                className="xp-button"
                onClick={() => {
                  const next = clampConfig(customDraft)
                  setDifficulty('custom')
                  startGame(next)
                  setDialog(null)
                }}
              >
                OK
              </button>
              <button type="button" className="xp-button" onClick={() => setDialog(null)}>
                Cancel
              </button>
            </>
          }
        >
          <NumberRow
            label="Height:"
            value={customDraft.height}
            min={CUSTOM_LIMITS.minHeight}
            max={CUSTOM_LIMITS.maxHeight}
            onChange={(height) => setCustomDraft((d) => ({ ...d, height }))}
          />
          <NumberRow
            label="Width:"
            value={customDraft.width}
            min={CUSTOM_LIMITS.minWidth}
            max={CUSTOM_LIMITS.maxWidth}
            onChange={(width) => setCustomDraft((d) => ({ ...d, width }))}
          />
          <NumberRow
            label="Mines:"
            value={customDraft.mines}
            min={CUSTOM_LIMITS.minMines}
            max={(customDraft.width - 1) * (customDraft.height - 1)}
            onChange={(mines) => setCustomDraft((d) => ({ ...d, mines }))}
          />
          <p style={{ margin: '10px 0 0', opacity: 0.75 }}>
            Height {CUSTOM_LIMITS.minHeight}–{CUSTOM_LIMITS.maxHeight}, width{' '}
            {CUSTOM_LIMITS.minWidth}–{CUSTOM_LIMITS.maxWidth}. Values outside the range are
            adjusted.
          </p>
        </Dialog>
      ) : null}

      {dialog === 'about' ? (
        <Dialog title="About Minesweeper" onClose={() => setDialog(null)}>
          <p style={{ margin: 0 }}>
            <strong>Minesweeper</strong>
            <br />
            A faithful browser rebuild of the Windows classic.
            <br />
            <br />
            Board sprites are drawn pixel by pixel at runtime — no bitmaps were copied from
            Windows.
          </p>
        </Dialog>
      ) : null}

      {dialog === 'help' ? (
        <Dialog title="Minesweeper Help" onClose={() => setDialog(null)}>
          <p style={{ margin: '0 0 8px' }}>
            <strong>The object of the game</strong> is to clear every square that does not hide a
            mine, as fast as possible.
          </p>
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            <li>
              <strong>Left click</strong> opens a square. A number tells you how many of the eight
              neighbouring squares hold mines.
            </li>
            <li>
              <strong>Right click</strong> plants a flag; again for a question mark.
            </li>
            <li>
              <strong>Both buttons</strong> on a number whose flags are all placed opens every
              remaining neighbour at once.
            </li>
            <li>
              <strong>Touch:</strong> tap to open, hold to flag.
            </li>
            <li>
              <strong>Keyboard:</strong> arrow keys, Enter to open, F to flag, F2 for a new game.
            </li>
          </ul>
        </Dialog>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */

function BestTimeRow({
  label,
  seconds,
  name,
}: {
  label: string
  seconds: number
  name: string
}) {
  return (
    <>
      <span className="ms-best__label">{label}:</span>
      <span className="ms-best__time">{seconds} seconds</span>
      <span className="ms-best__name">{name}</span>
    </>
  )
}

function NumberRow({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  return (
    <div className="dialog__row">
      <label htmlFor={`ms-${label}`}>{label}</label>
      <input
        id={`ms-${label}`}
        className="xp-input"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value)
          onChange(Number.isFinite(n) ? n : min)
        }}
      />
    </div>
  )
}
