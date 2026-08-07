import {
  BALL_R,
  BUMPERS,
  DRAIN_Y,
  DROP_TARGETS,
  FLIPPER_LEFT,
  FLIPPER_RIGHT,
  LANE_LEFT,
  LANE_X,
  MISSIONS,
  PLUNGER_REST_Y,
  RANKS,
  RANK_LANES,
  REENTRY,
  SAUCER,
  WALLS,
  type FlipperDef,
  type Segment,
} from './table'

/* ------------------------------------------------------------------ *
 * Space Cadet — simulation
 *
 * Pure state plus a `step` that advances it. No DOM, no React: the
 * component owns the clock and the canvas, this file owns the ball.
 *
 * Everything is in table units per second. The solver runs a fixed
 * 1/300s substep — a pinball crosses the table in under a second and
 * anything coarser tunnels straight through a 5-unit wall.
 * ------------------------------------------------------------------ */

export const SUBSTEP = 1 / 300

/** Table incline. Roughly 6.5 degrees of real gravity, scaled to units. */
const GRAVITY = 540
const MAX_SPEED = 1150
/** Felt drag, per substep. Most energy should go to collisions, not air. */
const DRAG = 0.9999

const FLIP_UP_SPEED = 26
const FLIP_DOWN_SPEED = 15
const FLIP_E = 0.4

const PLUNGER_CHARGE = 1.35
const PLUNGER_MIN = 300
const PLUNGER_MAX = 1040

const NUDGE_VX = 105
const NUDGE_VY = -55
/**
 * The meter takes 1 per nudge and bleeds off continuously, so the limit
 * sits below 3: three shoves inside a couple of seconds tilt, three
 * spread across a ball do not.
 */
const TILT_LIMIT = 2.5
const TILT_DECAY = 0.55

const SAUCER_HOLD = 1.1
const BALLS_PER_GAME = 3
const EXTRA_BALL_AT = 250_000

export type Phase = 'attract' | 'ready' | 'play' | 'over'

export type EventKind =
  | 'launch'
  | 'flipper'
  | 'bumper'
  | 'sling'
  | 'target'
  | 'bank'
  | 'lane'
  | 'reentry'
  | 'saucer'
  | 'promote'
  | 'extraBall'
  | 'drain'
  | 'tilt'
  | 'gameOver'

export interface Flipper {
  angle: number
  omega: number
  held: boolean
}

export interface Ball {
  x: number
  y: number
  vx: number
  vy: number
}

export interface PinballState {
  phase: Phase
  ball: Ball
  ballsLeft: number
  score: number
  multiplier: number
  rank: number
  /** Which of the three rank lanes are lit this cycle. */
  lanes: boolean[]
  /** Standing drop targets. */
  targets: boolean[]
  /** Completed drop-target banks this game. */
  banks: number
  flippers: { left: Flipper; right: Flipper }
  plunger: { pull: number; charging: boolean }
  /** `armed` blocks an instant re-capture while the kick is still in it. */
  saucer: { held: boolean; timer: number; armed: boolean }
  tilt: { meter: number; tilted: boolean; shake: number }
  /** Per-bumper flash timers, for the renderer. */
  bumperFlash: number[]
  laneFlash: number[]
  targetFlash: number[]
  slingFlash: { left: number; right: number }
  reentryFlash: number
  /** Cleared while the ball sits on the re-entry insert, so it pays once. */
  reentryArmed: boolean
  message: string
  messageTtl: number
  /** Seconds the ball has been slow and going nowhere. */
  stuck: number
  extraAwarded: boolean
}

export interface StepInput {
  left: boolean
  right: boolean
  plunger: boolean
  /** -1 nudges the table left, +1 right, 0 nothing. */
  nudge: number
}

/* ------------------------------------------------------------------ */

export function createState(): PinballState {
  return {
    phase: 'attract',
    ball: { x: LANE_X, y: PLUNGER_REST_Y - BALL_R, vx: 0, vy: 0 },
    ballsLeft: BALLS_PER_GAME,
    score: 0,
    multiplier: 1,
    rank: 0,
    lanes: [false, false, false],
    targets: [true, true, true],
    banks: 0,
    flippers: {
      left: { angle: FLIPPER_LEFT.rest, omega: 0, held: false },
      right: { angle: FLIPPER_RIGHT.rest, omega: 0, held: false },
    },
    plunger: { pull: 0, charging: false },
    saucer: { held: false, timer: 0, armed: true },
    tilt: { meter: 0, tilted: false, shake: 0 },
    bumperFlash: BUMPERS.map(() => 0),
    laneFlash: RANK_LANES.map(() => 0),
    targetFlash: DROP_TARGETS.map(() => 0),
    slingFlash: { left: 0, right: 0 },
    reentryFlash: 0,
    reentryArmed: true,
    message: 'PRESS F2 TO PLAY',
    messageTtl: Infinity,
    stuck: 0,
    extraAwarded: false,
  }
}

export function newGame(state: PinballState): void {
  const fresh = createState()
  Object.assign(state, fresh)
  state.phase = 'ready'
  state.message = MISSIONS[0] ?? ''
  state.messageTtl = 4
  parkInLane(state)
}

function parkInLane(state: PinballState): void {
  state.ball.x = LANE_X
  state.ball.y = PLUNGER_REST_Y - BALL_R
  state.ball.vx = 0
  state.ball.vy = 0
  state.plunger.pull = 0
  state.plunger.charging = false
  state.reentryArmed = true
  state.saucer.held = false
  state.saucer.timer = 0
  state.saucer.armed = true
  state.tilt.meter = 0
  state.tilt.tilted = false
  state.stuck = 0
}

function say(state: PinballState, text: string, ttl = 2.6): void {
  state.message = text
  state.messageTtl = ttl
}

function award(state: PinballState, base: number): void {
  if (state.tilt.tilted) return
  state.score += base * state.multiplier
}

/* ------------------------------------------------------------------ *
 * Step
 * ------------------------------------------------------------------ */

export function step(state: PinballState, dt: number, input: StepInput, out: EventKind[]): void {
  decayTimers(state, dt)
  driveFlippers(state, dt, input)

  if (state.phase === 'ready') {
    chargePlunger(state, dt, input, out)
    return
  }
  if (state.phase !== 'play') return

  if (input.nudge !== 0 && !state.tilt.tilted) {
    state.ball.vx += NUDGE_VX * input.nudge
    state.ball.vy += NUDGE_VY
    state.tilt.meter += 1
    state.tilt.shake = 0.22
    if (state.tilt.meter >= TILT_LIMIT) {
      state.tilt.tilted = true
      state.flippers.left.held = false
      state.flippers.right.held = false
      say(state, 'TILT', 4)
      out.push('tilt')
    }
  }

  if (state.saucer.held) {
    state.saucer.timer -= dt
    state.ball.x = SAUCER.x
    state.ball.y = SAUCER.y
    state.ball.vx = 0
    state.ball.vy = 0
    if (state.saucer.timer <= 0) {
      state.saucer.held = false
      state.saucer.armed = false
      // Kicked back out towards the upper playfield. A real kicker is
      // never twice the same, and the scatter stops the table settling
      // into a loop the player can farm.
      state.ball.vx = -150 - Math.random() * 90
      state.ball.vy = -480 - Math.random() * 120
    }
    return
  }

  const steps = Math.max(1, Math.round(dt / SUBSTEP))
  const h = dt / steps
  for (let i = 0; i < steps; i++) integrate(state, h, out)

  checkSensors(state, out)
  checkStuck(state, dt)

  // A weak launch drops the ball back onto the plunger. Hand the lane
  // back to the player rather than leaving it dead at the bottom.
  if (
    state.ball.x > LANE_LEFT + BALL_R &&
    state.ball.y > 440 &&
    Math.hypot(state.ball.vx, state.ball.vy) < 40
  ) {
    state.phase = 'ready'
    parkInLane(state)
    return
  }

  if (state.ball.y > DRAIN_Y + BALL_R * 2) loseBall(state, out)
}

function decayTimers(state: PinballState, dt: number): void {
  if (state.messageTtl !== Infinity) state.messageTtl = Math.max(0, state.messageTtl - dt)
  state.tilt.meter = Math.max(0, state.tilt.meter - TILT_DECAY * dt)
  state.tilt.shake = Math.max(0, state.tilt.shake - dt)
  for (let i = 0; i < state.bumperFlash.length; i++) {
    state.bumperFlash[i] = Math.max(0, (state.bumperFlash[i] ?? 0) - dt * 4)
  }
  for (let i = 0; i < state.laneFlash.length; i++) {
    state.laneFlash[i] = Math.max(0, (state.laneFlash[i] ?? 0) - dt * 3)
  }
  for (let i = 0; i < state.targetFlash.length; i++) {
    state.targetFlash[i] = Math.max(0, (state.targetFlash[i] ?? 0) - dt * 3)
  }
  state.slingFlash.left = Math.max(0, state.slingFlash.left - dt * 5)
  state.slingFlash.right = Math.max(0, state.slingFlash.right - dt * 5)
  state.reentryFlash = Math.max(0, state.reentryFlash - dt * 2)
}

/* -- Flippers ------------------------------------------------------- */

function driveFlippers(state: PinballState, dt: number, input: StepInput): void {
  const dead = state.tilt.tilted
  state.flippers.left.held = input.left && !dead
  state.flippers.right.held = input.right && !dead
  sweep(state.flippers.left, FLIPPER_LEFT, dt)
  sweep(state.flippers.right, FLIPPER_RIGHT, dt)
}

function sweep(flipper: Flipper, def: FlipperDef, dt: number): void {
  const target = flipper.held ? def.up : def.rest
  const delta = target - flipper.angle
  if (Math.abs(delta) < 1e-4) {
    flipper.angle = target
    flipper.omega = 0
    return
  }
  const speed = flipper.held ? FLIP_UP_SPEED : FLIP_DOWN_SPEED
  const move = Math.sign(delta) * Math.min(Math.abs(delta), speed * dt)
  flipper.angle += move
  flipper.omega = move / dt
}

/* -- Plunger -------------------------------------------------------- */

function chargePlunger(state: PinballState, dt: number, input: StepInput, out: EventKind[]): void {
  const p = state.plunger
  if (input.plunger) {
    p.charging = true
    p.pull = Math.min(1, p.pull + dt * PLUNGER_CHARGE)
    state.ball.y = PLUNGER_REST_Y - BALL_R + p.pull * 16
    return
  }
  if (!p.charging) return

  const power = PLUNGER_MIN + (PLUNGER_MAX - PLUNGER_MIN) * p.pull
  state.ball.vy = -power
  state.ball.vx = (Math.random() - 0.5) * 12
  p.charging = false
  p.pull = 0
  state.phase = 'play'
  out.push('launch')
}

/* -- Integration ---------------------------------------------------- */

function integrate(state: PinballState, h: number, out: EventKind[]): void {
  const ball = state.ball
  ball.vy += GRAVITY * h
  ball.vx *= DRAG
  ball.vy *= DRAG
  ball.x += ball.vx * h
  ball.y += ball.vy * h

  for (const wall of WALLS) hitSegment(state, wall, out)

  for (let i = 0; i < DROP_TARGETS.length; i++) {
    if (!(state.targets[i] ?? false)) continue
    const t = DROP_TARGETS[i]
    if (!t) continue
    if (
      resolveSegment(ball, t.ax, t.ay, t.bx, t.by, 0.3, 0) &&
      !state.tilt.tilted
    ) {
      state.targets[i] = false
      state.targetFlash[i] = 1
      award(state, 500)
      out.push('target')
      if (state.targets.every((standing) => !standing)) completeBank(state, out)
    }
  }

  for (let i = 0; i < BUMPERS.length; i++) {
    const b = BUMPERS[i]
    if (!b) continue
    const hit = resolveCircle(ball, b.x, b.y, b.r, b.e, b.kick)
    if (hit && b.scoring) {
      state.bumperFlash[i] = 1
      award(state, 100)
      out.push('bumper')
    }
  }

  hitFlipper(state, state.flippers.left, FLIPPER_LEFT, out)
  hitFlipper(state, state.flippers.right, FLIPPER_RIGHT, out)

  const speed = Math.hypot(ball.vx, ball.vy)
  if (speed > MAX_SPEED) {
    ball.vx = (ball.vx / speed) * MAX_SPEED
    ball.vy = (ball.vy / speed) * MAX_SPEED
  }
}

function hitSegment(state: PinballState, wall: Segment, out: EventKind[]): void {
  const hit = resolveSegment(state.ball, wall.ax, wall.ay, wall.bx, wall.by, wall.e, wall.kick)
  if (!hit || wall.id === null) return
  if (wall.id === 'sling-left') {
    state.slingFlash.left = 1
    award(state, 50)
    out.push('sling')
  } else if (wall.id === 'sling-right') {
    state.slingFlash.right = 1
    award(state, 50)
    out.push('sling')
  }
}

/**
 * Segments are solid from both faces — the ball is never meant to be
 * on the far side of one, so there is no "outside" to get right.
 * Returns true when contact happened this substep.
 */
function resolveSegment(
  ball: Ball,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  e: number,
  kick: number,
): boolean {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  let t = len2 === 0 ? 0 : ((ball.x - ax) * dx + (ball.y - ay) * dy) / len2
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const cx = ax + dx * t
  const cy = ay + dy * t

  let nx = ball.x - cx
  let ny = ball.y - cy
  let d = Math.hypot(nx, ny)
  if (d >= BALL_R) return false

  if (d < 1e-6) {
    // Dead centre on the line: push out along its normal.
    nx = -dy
    ny = dx
    d = Math.hypot(nx, ny)
    if (d < 1e-6) return false
  }
  nx /= d
  ny /= d

  ball.x += nx * (BALL_R - d)
  ball.y += ny * (BALL_R - d)

  const vn = ball.vx * nx + ball.vy * ny
  if (vn < 0) {
    ball.vx -= (1 + e) * vn * nx
    ball.vy -= (1 + e) * vn * ny
  }
  // Rubber only fires on a real strike; a ball leaning on it stays put.
  if (kick > 0 && vn < -45) {
    ball.vx += nx * kick
    ball.vy += ny * kick
  }
  return true
}

function resolveCircle(
  ball: Ball,
  cx: number,
  cy: number,
  r: number,
  e: number,
  kick: number,
): boolean {
  let nx = ball.x - cx
  let ny = ball.y - cy
  let d = Math.hypot(nx, ny)
  const min = r + BALL_R
  if (d >= min) return false
  if (d < 1e-6) {
    nx = 0
    ny = -1
    d = 1
  } else {
    nx /= d
    ny /= d
  }

  ball.x = cx + nx * min
  ball.y = cy + ny * min

  const vn = ball.vx * nx + ball.vy * ny
  if (vn < 0) {
    ball.vx -= (1 + e) * vn * nx
    ball.vy -= (1 + e) * vn * ny
  }
  if (kick > 0) {
    ball.vx += nx * kick
    ball.vy += ny * kick
  }
  return true
}

/** A flipper is a capsule whose surface moves — that is the whole trick. */
function hitFlipper(
  state: PinballState,
  flipper: Flipper,
  def: FlipperDef,
  out: EventKind[],
): void {
  const ball = state.ball
  const tipX = def.px + Math.cos(flipper.angle) * def.length
  const tipY = def.py + Math.sin(flipper.angle) * def.length

  const dx = tipX - def.px
  const dy = tipY - def.py
  const len2 = dx * dx + dy * dy
  let t = len2 === 0 ? 0 : ((ball.x - def.px) * dx + (ball.y - def.py) * dy) / len2
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const cx = def.px + dx * t
  const cy = def.py + dy * t

  let nx = ball.x - cx
  let ny = ball.y - cy
  let d = Math.hypot(nx, ny)
  const min = BALL_R + def.radius
  if (d >= min) return
  if (d < 1e-6) {
    nx = 0
    ny = -1
    d = 1
  } else {
    nx /= d
    ny /= d
  }

  ball.x += nx * (min - d)
  ball.y += ny * (min - d)

  // Velocity of the bat at the contact point: omega x r.
  const rx = cx - def.px
  const ry = cy - def.py
  const batX = -flipper.omega * ry
  const batY = flipper.omega * rx

  const rvx = ball.vx - batX
  const rvy = ball.vy - batY
  const vn = rvx * nx + rvy * ny
  if (vn < 0) {
    const j = -(1 + FLIP_E) * vn
    ball.vx += j * nx
    ball.vy += j * ny
    if (Math.abs(flipper.omega) > 6 && Math.abs(vn) > 40) out.push('flipper')
  }
}

/* -- Sensors -------------------------------------------------------- */

function inside(ball: Ball, x: number, y: number, r: number): boolean {
  return Math.hypot(ball.x - x, ball.y - y) < r
}

function checkSensors(state: PinballState, out: EventKind[]): void {
  if (state.tilt.tilted) return

  for (let i = 0; i < RANK_LANES.length; i++) {
    const lane = RANK_LANES[i]
    if (!lane) continue
    if (state.lanes[i] ?? false) continue
    if (!inside(state.ball, lane.x, lane.y, lane.r)) continue
    state.lanes[i] = true
    state.laneFlash[i] = 1
    award(state, 250)
    out.push('lane')
    if (state.lanes.every(Boolean)) promote(state, out)
  }

  // Re-entry lane. Latched, so one pass through the horseshoe pays once.
  const onReentry = inside(state.ball, REENTRY.x, REENTRY.y, REENTRY.r)
  if (onReentry && state.reentryArmed) {
    state.reentryArmed = false
    state.reentryFlash = 1
    award(state, 1000)
    say(state, 'RE-ENTRY LANE', 1.8)
    out.push('reentry')
  } else if (!onReentry && !inside(state.ball, REENTRY.x, REENTRY.y, REENTRY.r * 3)) {
    state.reentryArmed = true
  }

  if (!state.saucer.armed && !inside(state.ball, SAUCER.x, SAUCER.y, SAUCER.r * 2.5)) {
    state.saucer.armed = true
  }
  if (state.saucer.armed && !state.saucer.held && inside(state.ball, SAUCER.x, SAUCER.y, SAUCER.r)) {
    state.saucer.held = true
    state.saucer.timer = SAUCER_HOLD
    award(state, 7500)
    say(state, 'HYPERSPACE BONUS')
    out.push('saucer')
  }

  if (!state.extraAwarded && state.score >= EXTRA_BALL_AT) {
    state.extraAwarded = true
    state.ballsLeft += 1
    say(state, 'EXTRA BALL', 3.4)
    out.push('extraBall')
  }
}

function completeBank(state: PinballState, out: EventKind[]): void {
  state.banks += 1
  state.multiplier = Math.min(5, state.multiplier + 1)
  award(state, 5000)
  say(state, `MISSION COMPLETE  ${state.multiplier}X`, 3)
  out.push('bank')
  for (let i = 0; i < state.targets.length; i++) state.targets[i] = true
}

function promote(state: PinballState, out: EventKind[]): void {
  state.rank = Math.min(RANKS.length - 1, state.rank + 1)
  award(state, 5000 * (state.rank + 1))
  for (let i = 0; i < state.lanes.length; i++) state.lanes[i] = false
  say(state, `PROMOTED — ${(RANKS[state.rank] ?? '').toUpperCase()}`, 3.4)
  out.push('promote')
}

/**
 * A ball that has stopped in a pocket gets a gentle shove, not a nudge.
 * Holding a flipper up to trap the ball is a legitimate move, so a held
 * flipper suspends the timer rather than fighting the player for it.
 */
function checkStuck(state: PinballState, dt: number): void {
  if (state.flippers.left.held || state.flippers.right.held) {
    state.stuck = 0
    return
  }
  const slow = Math.hypot(state.ball.vx, state.ball.vy) < 22
  state.stuck = slow ? state.stuck + dt : 0
  if (state.stuck < 3) return
  state.stuck = 0
  state.ball.vx += (Math.random() - 0.5) * 220
  state.ball.vy -= 140
}

function loseBall(state: PinballState, out: EventKind[]): void {
  state.ballsLeft -= 1
  out.push('drain')
  if (state.ballsLeft <= 0) {
    state.phase = 'over'
    state.message = 'GAME OVER'
    state.messageTtl = Infinity
    out.push('gameOver')
    return
  }
  state.phase = 'ready'
  parkInLane(state)
  say(state, 'BALL LOST — LAUNCH AGAIN', 3.2)
}
