/* ------------------------------------------------------------------ *
 * Space Cadet — table geometry
 *
 * One coordinate system for everything: 300 x 500 units of playfield
 * with an 84-unit control deck bolted underneath. The renderer scales
 * that whole block to the window; nothing else in the app knows about
 * pixels.
 *
 * Curves are polylines. A pinball is small relative to the table, and
 * sixteen chords across a quarter turn are indistinguishable from a
 * true arc at contact while keeping the solver to one primitive.
 * ------------------------------------------------------------------ */

export const PLAYFIELD_W = 300
export const PLAYFIELD_H = 500
export const DECK_H = 84
export const CANVAS_W = PLAYFIELD_W
export const CANVAS_H = PLAYFIELD_H + DECK_H

export const BALL_R = 7

/** Below this the ball is gone — the gap between the flippers. */
export const DRAIN_Y = 486

/* -- Plunger lane --------------------------------------------------- */

export const LANE_X = 268
export const LANE_LEFT = 252
export const LANE_RIGHT = 284
export const PLUNGER_REST_Y = 470

/* ------------------------------------------------------------------ *
 * Primitives
 * ------------------------------------------------------------------ */

export interface Segment {
  ax: number
  ay: number
  bx: number
  by: number
  /** Restitution, 0..1. */
  e: number
  /** Extra impulse along the contact normal — rubber, slingshots. */
  kick: number
  /** Non-null on anything the game scores. */
  id: string | null
}

export interface Bumper {
  x: number
  y: number
  r: number
  e: number
  kick: number
  /** Pop bumpers score; smooth posts just deflect. */
  scoring: boolean
}

export interface Rollover {
  id: string
  x: number
  y: number
  r: number
  /** Letter painted on the lane insert. */
  label: string
}

export interface DropTarget {
  ax: number
  ay: number
  bx: number
  by: number
}

interface SegOptions {
  e?: number
  kick?: number
  id?: string
}

function seg(ax: number, ay: number, bx: number, by: number, o: SegOptions = {}): Segment {
  return { ax, ay, bx, by, e: o.e ?? 0.34, kick: o.kick ?? 0, id: o.id ?? null }
}

/** Chain of segments through a point list. */
function chain(points: readonly (readonly [number, number])[], o: SegOptions = {}): Segment[] {
  const out: Segment[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    if (!a || !b) continue
    out.push(seg(a[0], a[1], b[0], b[1], o))
  }
  return out
}

/** Polyline approximation of an arc, sweeping a0 -> a1 in radians. */
function arcPoints(
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  steps = 14,
): (readonly [number, number])[] {
  const pts: (readonly [number, number])[] = []
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const)
  }
  return pts
}

const DEG = Math.PI / 180

/* ------------------------------------------------------------------ *
 * Walls
 *
 * The table reads as three enclosures: the outer shell, the launch
 * lane on the right, and the horseshoe channel that carries a launched
 * ball over the top and spits it back out on the left.
 * ------------------------------------------------------------------ */

const OUTER: Segment[] = [
  // Left flank, down to where the apron begins.
  ...chain([
    [8, 150],
    [8, 336],
  ]),
  // Left apron: the ramp that delivers a rolling ball to the flipper.
  // It must stop *above* the pivot — end it below and the ball settles
  // behind the hub where the bat can never reach it.
  ...chain([
    [8, 336],
    [44, 392],
    [86, 404],
  ]),
  // Top-left shoulder.
  ...chain(arcPoints(78, 150, 70, 180 * DEG, 270 * DEG)),
  // Top rail.
  ...chain([
    [78, 80],
    [214, 80],
  ]),
  // Top-right shoulder, curving down into the launch lane.
  ...chain(arcPoints(214, 150, 70, 270 * DEG, 360 * DEG)),
  // Outer wall of the launch lane, and its floor.
  ...chain([
    [284, 150],
    [284, 492],
    [252, 492],
  ]),
  // Lane divider. Its top opening is the mouth of the channel.
  ...chain([
    [252, 172],
    [252, 336],
  ]),
  // Right apron.
  ...chain([
    [252, 336],
    [216, 392],
    [174, 404],
  ]),
  // The lower half of the divider only ever sees the ball from inside
  // the lane, but it has to be solid from both sides.
  ...chain([
    [252, 336],
    [252, 492],
  ]),
]

/** Ceiling of the playfield — the inside edge of the horseshoe. */
const CHANNEL: Segment[] = [
  ...chain(arcPoints(78, 150, 36, 180 * DEG, 270 * DEG)),
  ...chain([
    [78, 114],
    [214, 114],
  ]),
  ...chain(arcPoints(214, 150, 36, 270 * DEG, 356 * DEG)),
]

/**
 * Slingshots: live rubber above each flipper.
 *
 * The back edge runs parallel to the apron rail, twenty units off it,
 * so the gap is an inlane of constant width. Let the two converge and
 * the ball wedges in the crack and the game is over.
 */
export const SLING_LEFT = { ax: 86, ay: 352, bx: 61, by: 381 } as const
export const SLING_RIGHT = { ax: 174, ay: 352, bx: 199, by: 381 } as const

const SLINGSHOTS: Segment[] = [
  seg(SLING_LEFT.ax, SLING_LEFT.ay, SLING_LEFT.bx, SLING_LEFT.by, {
    e: 0.5,
    kick: 260,
    id: 'sling-left',
  }),
  ...chain([
    [30, 330],
    [61, 381],
  ]),
  ...chain([
    [30, 330],
    [86, 352],
  ]),
  seg(SLING_RIGHT.ax, SLING_RIGHT.ay, SLING_RIGHT.bx, SLING_RIGHT.by, {
    e: 0.5,
    kick: 260,
    id: 'sling-right',
  }),
  ...chain([
    [230, 330],
    [199, 381],
  ]),
  ...chain([
    [230, 330],
    [174, 352],
  ]),
]

/** Guide rails that shape the upper playfield. */
const GUIDES: Segment[] = [
  // Deflector under the channel mouth. It has to reach the outer rail:
  // a ball hugging the wall on the way out would otherwise slip past
  // and dribble all the way down the flank without touching anything.
  seg(8, 168, 58, 206, { e: 0.45 }),
  // Mirror rail, feeding the saucer approach.
  seg(252, 168, 202, 206, { e: 0.45 }),
]

export const WALLS: readonly Segment[] = [...OUTER, ...CHANNEL, ...SLINGSHOTS, ...GUIDES]

/* ------------------------------------------------------------------ *
 * Round furniture
 * ------------------------------------------------------------------ */

export const BUMPERS: readonly Bumper[] = [
  { x: 84, y: 214, r: 13, e: 0.5, kick: 300, scoring: true },
  { x: 150, y: 178, r: 13, e: 0.5, kick: 300, scoring: true },
  { x: 216, y: 214, r: 13, e: 0.5, kick: 300, scoring: true },
  // Smooth posts — no pop, just geometry.
  { x: 150, y: 262, r: 6, e: 0.42, kick: 0, scoring: false },
  { x: 60, y: 252, r: 6, e: 0.42, kick: 0, scoring: false },
  { x: 240, y: 252, r: 6, e: 0.42, kick: 0, scoring: false },
]

/* ------------------------------------------------------------------ *
 * Scoring inserts
 * ------------------------------------------------------------------ */

/** Three lanes under the ceiling: light all three to earn a promotion. */
export const RANK_LANES: readonly Rollover[] = [
  { id: 'rank-a', x: 104, y: 142, r: 10, label: 'S' },
  { id: 'rank-b', x: 150, y: 142, r: 10, label: 'P' },
  { id: 'rank-c', x: 196, y: 142, r: 10, label: 'C' },
]

/** Sits in the horseshoe, so every launch collects it. */
export const REENTRY: Rollover = { id: 'reentry', x: 150, y: 97, r: 11, label: '' }

/** Mission bank. While standing they are walls; dropped, they are gone. */
export const DROP_TARGETS: readonly DropTarget[] = [
  { ax: 36, ay: 306, bx: 54, by: 306 },
  { ax: 62, ay: 306, bx: 80, by: 306 },
  { ax: 88, ay: 306, bx: 106, by: 306 },
]

/** Hyperspace: swallows the ball, pays, then kicks it back out. */
export const SAUCER = { x: 212, y: 290, r: 12 } as const

/* ------------------------------------------------------------------ *
 * Flippers
 * ------------------------------------------------------------------ */

export interface FlipperDef {
  px: number
  py: number
  length: number
  radius: number
  rest: number
  up: number
}

export const FLIPPER_LEFT: FlipperDef = {
  px: 82,
  py: 418,
  length: 38,
  radius: 6.5,
  rest: 30 * DEG,
  up: -28 * DEG,
}

export const FLIPPER_RIGHT: FlipperDef = {
  px: 178,
  py: 418,
  length: 38,
  radius: 6.5,
  rest: 150 * DEG,
  up: 208 * DEG,
}

/* ------------------------------------------------------------------ *
 * Ranks
 * ------------------------------------------------------------------ */

export const RANKS: readonly string[] = [
  'Cadet',
  'Ensign',
  'Lieutenant',
  'Captain',
  'Lt. Commander',
  'Commander',
  'Commodore',
  'Admiral',
  'Fleet Admiral',
]

/** Flavour for the deck ticker, one per promotion. */
export const MISSIONS: readonly string[] = [
  'MISSION: PRACTICE FLIGHT',
  'MISSION: SELECT MISSION',
  'MISSION: RESCUE OPERATION',
  'MISSION: SATELLITE DEPLOY',
  'MISSION: SPACE STATION',
  'MISSION: RECHARGE FUEL',
  'MISSION: ALIEN MENACE',
  'MISSION: MAELSTROM',
  'MISSION: BLACK HOLE THREAT',
]
