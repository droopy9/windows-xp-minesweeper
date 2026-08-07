import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MenuBar, type MenuDef } from '../../os/Menu'
import { Dialog } from '../../os/Dialog'
import { useShell, type WindowInstance } from '../../os/store'
import { useCoarsePointer } from '../../os/usePointer'
import { createRenderer, type Renderer } from './render'
import { Sfx } from './audio'
import { createState, newGame, step, type EventKind, type PinballState } from './engine'
import { CANVAS_H, CANVAS_W, PLAYFIELD_H, RANKS } from './table'
import './pinball.css'

/* ------------------------------------------------------------------ *
 * 3D Pinball for Windows — Space Cadet
 *
 * The simulation lives in a ref and is driven by requestAnimationFrame;
 * React never sees the ball. Only the handful of values a human reads
 * between flips — score, ball, rank, phase — are mirrored into state,
 * and then only when they change.
 * ------------------------------------------------------------------ */

/** Outer tick. The engine substeps this down to 1/300 internally. */
const FRAME = 1 / 120
const STORAGE_KEY = 'pinball.highScores'
const SCORE_SLOTS = 5

interface HighScore {
  name: string
  score: number
  rank: string
}

interface Hud {
  phase: PinballState['phase']
  score: number
  ballsLeft: number
  rank: number
}

type DialogName = 'scores' | 'about' | 'help' | 'newScore' | null

function loadScores(): HighScore[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((entry): entry is HighScore => {
        if (typeof entry !== 'object' || entry === null) return false
        const e = entry as Record<string, unknown>
        return typeof e['name'] === 'string' && typeof e['score'] === 'number'
      })
      .map((entry) => ({
        name: entry.name.slice(0, 24),
        score: Math.max(0, Math.floor(entry.score)),
        rank: typeof entry.rank === 'string' ? entry.rank : 'Cadet',
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, SCORE_SLOTS)
  } catch {
    // A corrupt or unavailable store is not worth a crash.
    return []
  }
}

function saveScores(scores: readonly HighScore[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(scores))
  } catch {
    /* private browsing: scores simply do not persist */
  }
}

export function Pinball({ win }: { win: WindowInstance }) {
  const activeId = useShell((s) => s.activeId)
  const systemVolume = useShell((s) => s.volume)
  const systemMuted = useShell((s) => s.muted)
  const coarse = useCoarsePointer()

  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<Renderer | null>(null)
  const stateRef = useRef<PinballState>(createState())
  const sfxRef = useRef<Sfx>(new Sfx())
  const inputRef = useRef({ left: false, right: false, plunger: false, nudge: 0 })
  const pausedRef = useRef(false)

  const [hud, setHud] = useState<Hud>({ phase: 'attract', score: 0, ballsLeft: 3, rank: 0 })
  const [paused, setPaused] = useState(false)
  const [soundOn, setSoundOn] = useState(true)
  const [dialog, setDialog] = useState<DialogName>(null)
  const [scores, setScores] = useState<HighScore[]>(loadScores)
  const [nameDraft, setNameDraft] = useState('Player')
  /** One high-score prompt per finished game. */
  const posted = useRef(false)

  const visible = !win.minimized
  const focused = activeId === win.id && visible
  // Losing focus pauses, exactly as the original does on alt-tab. A
  // modal on top counts as losing focus too — nobody wants the ball to
  // drain while they are typing their name into the high-score box.
  const halted = paused || !focused || dialog !== null

  useEffect(() => {
    pausedRef.current = halted
  }, [halted])

  /* -- Canvas + renderer ------------------------------------------ */

  useEffect(() => {
    const canvas = canvasRef.current
    const stage = stageRef.current
    if (!canvas || !stage) return

    const renderer = createRenderer(canvas)
    rendererRef.current = renderer

    const fit = () => {
      const box = stage.getBoundingClientRect()
      const width = Math.max(80, box.width - 8)
      const height = Math.max(120, box.height - 8)
      // Keep the cabinet's aspect; the renderer letterboxes the rest.
      const scale = Math.min(width / CANVAS_W, height / CANVAS_H)
      renderer.resize(Math.floor(CANVAS_W * scale), Math.floor(CANVAS_H * scale))
    }

    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(stage)
    return () => {
      observer.disconnect()
      rendererRef.current = null
    }
  }, [])

  // The deck readout is drawn in the arcade face the leaderboard uses.
  // Canvas will silently fall back to Courier if it is not resident yet,
  // so ask for it up front rather than after the first frame.
  useEffect(() => {
    void document.fonts?.load('9px "Press Start 2P"')
  }, [])

  /* -- The loop ---------------------------------------------------- */

  useEffect(() => {
    let raf = 0
    let last = performance.now()
    let acc = 0
    const events: EventKind[] = []

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now

      const state = stateRef.current
      if (!pausedRef.current) {
        acc = Math.min(acc + dt, 0.25)
        while (acc >= FRAME) {
          step(state, FRAME, inputRef.current, events)
          inputRef.current.nudge = 0
          acc -= FRAME
        }
        if (events.length > 0) {
          const sfx = sfxRef.current
          // A bumper storm can raise the same event a dozen times in a
          // frame; one voice per kind is plenty and spares the mixer.
          for (const kind of new Set(events)) sfx.play(kind)
          events.length = 0
        }
      }

      rendererRef.current?.draw(state, now, pausedRef.current)

      setHud((prev) =>
        prev.phase === state.phase &&
        prev.score === state.score &&
        prev.ballsLeft === state.ballsLeft &&
        prev.rank === state.rank
          ? prev
          : {
              phase: state.phase,
              score: state.score,
              ballsLeft: state.ballsLeft,
              rank: state.rank,
            },
      )
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  /* -- Sound ------------------------------------------------------- */

  useEffect(() => {
    sfxRef.current.setLevel(systemMuted ? 0 : systemVolume)
  }, [systemVolume, systemMuted])

  useEffect(() => {
    sfxRef.current.enabled = soundOn
  }, [soundOn])

  useEffect(() => {
    const sfx = sfxRef.current
    return () => sfx.close()
  }, [])

  /* -- Commands ---------------------------------------------------- */

  const startGame = useCallback(() => {
    newGame(stateRef.current)
    posted.current = false
    setPaused(false)
    sfxRef.current.resume()
  }, [])

  const togglePause = useCallback(() => {
    if (stateRef.current.phase === 'attract' || stateRef.current.phase === 'over') return
    setPaused((p) => !p)
  }, [])

  /* -- Keyboard ---------------------------------------------------- */

  useEffect(() => {
    if (!focused || dialog !== null) {
      // Whatever was held stays held forever otherwise.
      inputRef.current.left = false
      inputRef.current.right = false
      inputRef.current.plunger = false
      return
    }

    const onDown = (e: KeyboardEvent) => {
      if (e.repeat) {
        // Holding a flipper must not re-trigger anything, but the flag
        // is already set; swallow the repeat and keep the page still.
        if (e.key === ' ') e.preventDefault()
        return
      }
      const input = inputRef.current
      const key = e.key.toLowerCase()

      if (key === 'z' || key === ',' || key === 'arrowleft') {
        input.left = true
      } else if (key === '/' || key === '.' || key === 'arrowright') {
        input.right = true
      } else if (key === ' ' || key === 'arrowdown') {
        input.plunger = true
        sfxRef.current.resume()
      } else if (key === 'x') {
        input.nudge = -1
      } else if (key === 'c') {
        input.nudge = 1
      } else if (e.key === 'F2') {
        startGame()
      } else if (e.key === 'F3') {
        togglePause()
      } else {
        return
      }
      e.preventDefault()
    }

    const onUp = (e: KeyboardEvent) => {
      const input = inputRef.current
      const key = e.key.toLowerCase()
      if (key === 'z' || key === ',' || key === 'arrowleft') input.left = false
      else if (key === '/' || key === '.' || key === 'arrowright') input.right = false
      else if (key === ' ' || key === 'arrowdown') input.plunger = false
      else return
      e.preventDefault()
    }

    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
    }
  }, [dialog, focused, startGame, togglePause])

  /* -- Pointer ----------------------------------------------------- */

  const onCanvasDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      sfxRef.current.resume()
      const state = stateRef.current
      if (paused) {
        setPaused(false)
        return
      }
      if (state.phase === 'attract' || state.phase === 'over') {
        startGame()
        return
      }
      if (!coarse) return

      // Touch: the table itself is the controller. Bottom strip launches,
      // left half flips left, right half flips right.
      const renderer = rendererRef.current
      const canvas = event.currentTarget
      const point = renderer?.toTable(event.clientX, event.clientY, canvas.getBoundingClientRect())
      if (!point) return
      event.currentTarget.setPointerCapture(event.pointerId)
      if (point.y > PLAYFIELD_H - 60 && state.phase === 'ready') {
        inputRef.current.plunger = true
      } else if (point.x < CANVAS_W / 2) {
        inputRef.current.left = true
      } else {
        inputRef.current.right = true
      }
    },
    [coarse, paused, startGame],
  )

  const releasePointer = useCallback(() => {
    inputRef.current.left = false
    inputRef.current.right = false
    inputRef.current.plunger = false
  }, [])

  /* -- High scores -------------------------------------------------- */

  const qualifies = useCallback(
    (score: number) =>
      score > 0 &&
      (scores.length < SCORE_SLOTS || score > (scores[scores.length - 1]?.score ?? 0)),
    [scores],
  )

  useEffect(() => {
    if (hud.phase !== 'over' || posted.current) return
    posted.current = true
    if (qualifies(hud.score)) setDialog('newScore')
  }, [hud.phase, hud.score, qualifies])

  const commitScore = useCallback(() => {
    const name = nameDraft.trim() === '' ? 'Player' : nameDraft.trim()
    const entry: HighScore = {
      name,
      score: hud.score,
      rank: RANKS[hud.rank] ?? 'Cadet',
    }
    const next = [...scores, entry].sort((a, b) => b.score - a.score).slice(0, SCORE_SLOTS)
    setScores(next)
    saveScores(next)
    setDialog('scores')
  }, [hud.rank, hud.score, nameDraft, scores])

  /* -- Menus -------------------------------------------------------- */

  const menus: MenuDef[] = useMemo(
    () => [
      {
        label: 'Game',
        items: [
          { type: 'item', label: 'New Game', accel: 'F2', onSelect: startGame },
          {
            type: 'item',
            label: paused ? 'Resume Game' : 'Pause Game',
            accel: 'F3',
            onSelect: togglePause,
            disabled: hud.phase === 'attract' || hud.phase === 'over',
          },
          { type: 'separator' },
          { type: 'item', label: 'High Scores...', onSelect: () => setDialog('scores') },
        ],
      },
      {
        label: 'Options',
        items: [
          {
            type: 'item',
            label: 'Sound Effects',
            checked: soundOn,
            onSelect: () => setSoundOn((s) => !s),
          },
          { type: 'separator' },
          { type: 'item', label: 'Player Controls...', onSelect: () => setDialog('help') },
        ],
      },
      {
        label: 'Help',
        items: [
          { type: 'item', label: 'Contents', accel: 'F1', onSelect: () => setDialog('help') },
          { type: 'separator' },
          { type: 'item', label: 'About 3D Pinball...', onSelect: () => setDialog('about') },
        ],
      },
    ],
    [hud.phase, paused, soundOn, startGame, togglePause],
  )

  const rankName = RANKS[hud.rank] ?? 'Cadet'

  return (
    <div className="pin">
      <MenuBar menus={menus} />

      <div className="pin__stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          className="pin__canvas"
          tabIndex={0}
          aria-label="Space Cadet pinball table"
          onPointerDown={onCanvasDown}
          onPointerUp={releasePointer}
          onPointerCancel={releasePointer}
          onContextMenu={(e) => e.preventDefault()}
        />
        <p className="pin__status" role="status" aria-live="polite">
          {hud.phase === 'over'
            ? `Game over. Final score ${hud.score.toLocaleString('en-US')}, rank ${rankName}.`
            : `Score ${hud.score.toLocaleString('en-US')}. ${hud.ballsLeft} balls left. Rank ${rankName}.`}
        </p>
      </div>

      {coarse ? (
        <div className="pin__touch">
          <button
            type="button"
            className="xp-button"
            onPointerDown={() => {
              inputRef.current.left = true
            }}
            onPointerUp={releasePointer}
            onPointerLeave={releasePointer}
          >
            ◀ Flip
          </button>
          <button
            type="button"
            className="xp-button"
            onPointerDown={() => {
              sfxRef.current.resume()
              inputRef.current.plunger = true
            }}
            onPointerUp={releasePointer}
            onPointerLeave={releasePointer}
          >
            Launch
          </button>
          <button
            type="button"
            className="xp-button"
            onPointerDown={() => {
              inputRef.current.right = true
            }}
            onPointerUp={releasePointer}
            onPointerLeave={releasePointer}
          >
            Flip ▶
          </button>
        </div>
      ) : null}

      {/* ------------------------------------------------------------ */}

      {dialog === 'newScore' ? (
        <Dialog
          title="High Score"
          onClose={commitScore}
          onConfirm={commitScore}
          buttons={
            <button type="button" className="xp-button" onClick={commitScore}>
              OK
            </button>
          }
        >
          <p style={{ margin: '0 0 10px' }}>
            You scored {hud.score.toLocaleString('en-US')} points and retired as {rankName}.
            <br />
            Please enter your name.
          </p>
          <input
            className="xp-input"
            style={{ width: '100%' }}
            value={nameDraft}
            maxLength={24}
            onChange={(e) => setNameDraft(e.target.value)}
            aria-label="Your name"
          />
        </Dialog>
      ) : null}

      {dialog === 'scores' ? (
        <Dialog
          title="High Scores"
          onClose={() => setDialog(null)}
          onConfirm={() => setDialog(null)}
          buttons={
            <>
              <button
                type="button"
                className="xp-button"
                onClick={() => {
                  setScores([])
                  saveScores([])
                }}
              >
                Clear
              </button>
              <button type="button" className="xp-button" onClick={() => setDialog(null)}>
                OK
              </button>
            </>
          }
        >
          {scores.length === 0 ? (
            <p style={{ margin: 0 }}>No scores yet. The table is waiting.</p>
          ) : (
            <div className="pin-scores">
              {scores.map((entry, i) => (
                <Fragment key={`${entry.name}-${entry.score}-${i}`}>
                  <span>{i + 1}.</span>
                  <span>
                    {entry.name} <span className="pin-scores__rank">— {entry.rank}</span>
                  </span>
                  <span className="pin-scores__score">
                    {entry.score.toLocaleString('en-US')}
                  </span>
                </Fragment>
              ))}
            </div>
          )}
        </Dialog>
      ) : null}

      {dialog === 'help' ? (
        <Dialog title="Player Controls" onClose={() => setDialog(null)}>
          <dl className="pin-help" style={{ margin: 0 }}>
            <dt>Left flipper</dt>
            <dd>Z, comma, or the left arrow key</dd>
            <dt>Right flipper</dt>
            <dd>/ , full stop, or the right arrow key</dd>
            <dt>Plunger</dt>
            <dd>Hold Space to charge, release to launch</dd>
            <dt>Nudge the table</dt>
            <dd>X and C. Three nudges in quick succession tilts the table and kills the ball.</dd>
            <dt>New game / pause</dt>
            <dd>F2 and F3</dd>
          </dl>
          <p style={{ margin: '12px 0 0', color: '#4a4a44' }}>
            Light all three rank lanes under the ceiling for a promotion. Drop the mission bank for
            a score multiplier, and shoot Hyperspace for the big one.
          </p>
        </Dialog>
      ) : null}

      {dialog === 'about' ? (
        <Dialog title="About 3D Pinball" onClose={() => setDialog(null)}>
          <p style={{ margin: 0 }}>
            <strong>3D Pinball for Windows — Space Cadet</strong>
            <br />
            Rebuilt for the browser: the table geometry, physics and every pixel of art are drawn
            at runtime on a canvas. No original code, bitmaps or sounds are used.
            <br />
            <br />
            Rise through the ranks from Cadet to Fleet Admiral.
          </p>
        </Dialog>
      ) : null}
    </div>
  )
}
