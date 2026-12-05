/**
 * Pure cube model. Sticker geometry and move permutations are *derived* from
 * the axis convention in docs/cube-conventions.md (not copied from Kociemba's
 * tables), so this model is an independent check of the backend's cubie model.
 *
 * State: 54-char string in URFDLB order, nine row-major stickers per face.
 */

export type Face = 'U' | 'R' | 'F' | 'D' | 'L' | 'B'
export type Vec = readonly [number, number, number]

export const FACES: readonly Face[] = ['U', 'R', 'F', 'D', 'L', 'B']
export const SOLVED = FACES.map((f) => f.repeat(9)).join('')
export const CENTER_INDICES = [4, 13, 22, 31, 40, 49] as const

export const FACE_FRAMES: Record<Face, { normal: Vec; top: Vec; right: Vec }> = {
  U: { normal: [0, 1, 0], top: [0, 0, -1], right: [1, 0, 0] },
  R: { normal: [1, 0, 0], top: [0, 1, 0], right: [0, 0, -1] },
  F: { normal: [0, 0, 1], top: [0, 1, 0], right: [1, 0, 0] },
  D: { normal: [0, -1, 0], top: [0, 0, 1], right: [1, 0, 0] },
  L: { normal: [-1, 0, 0], top: [0, 1, 0], right: [0, 0, 1] },
  B: { normal: [0, 0, -1], top: [0, 1, 0], right: [-1, 0, 0] },
}

export interface Sticker {
  index: number
  face: Face
  row: number
  col: number
  /** Integer cubie position, components in {-1, 0, 1}. */
  pos: Vec
  normal: Vec
}

const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const key = (pos: Vec, normal: Vec) => `${pos.join(',')}|${normal.join(',')}`

export const STICKERS: readonly Sticker[] = FACES.flatMap((face, f) => {
  const { normal, top, right } = FACE_FRAMES[face]
  return Array.from({ length: 9 }, (_, i) => {
    const row = Math.floor(i / 3)
    const col = i % 3
    const pos = add(add(normal, top, 1 - row), right, col - 1)
    return { index: f * 9 + i, face, row, col, pos, normal }
  })
})

const INDEX_BY_KEY = new Map(STICKERS.map((s) => [key(s.pos, s.normal), s.index]))

/** Clockwise quarter turn seen from outside = -90° about the outward axis (Rodrigues, exact integers). */
export function rotateCW(v: Vec, axis: Vec): Vec {
  const c = cross(axis, v)
  const d = dot(axis, v)
  return [-c[0] + axis[0] * d, -c[1] + axis[1] * d, -c[2] + axis[2] * d]
}

export type Move = `${Face}${'' | "'" | '2'}`
export const MOVES: readonly Move[] = FACES.flatMap((f) => [f, `${f}'`, `${f}2`] as Move[])
const MOVE_RE = /^[URFDLB]['2]?$/

/** perm[i] = index whose sticker moves to i (new[i] = old[perm[i]]). */
function quarterPerm(face: Face): number[] {
  const axis = FACE_FRAMES[face].normal
  const perm = STICKERS.map((s) => s.index)
  for (const s of STICKERS) {
    if (dot(s.pos, axis) !== 1) continue
    const to = INDEX_BY_KEY.get(key(rotateCW(s.pos, axis), rotateCW(s.normal, axis)))
    if (to === undefined) throw new Error('geometry error')
    perm[to] = s.index
  }
  return perm
}

const compose = (p: number[], q: number[]) => q.map((i) => p[i]) // apply p then q

export const PERMS: Record<Move, number[]> = Object.fromEntries(
  FACES.flatMap((f) => {
    const q = quarterPerm(f)
    const h = compose(q, q)
    return [
      [f, q],
      [`${f}2`, h],
      [`${f}'`, compose(h, q)],
    ]
  }),
) as Record<Move, number[]>

export const isMove = (t: string): t is Move => MOVE_RE.test(t)

export function parseMoves(text: string): Move[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean)
  for (const t of tokens) if (!isMove(t)) throw new Error(`Invalid move: ${t}`)
  return tokens as Move[]
}

/** Works for any per-sticker array (face letters, colours, ...). */
export function permute<T>(items: readonly T[], move: Move): T[] {
  return PERMS[move].map((i) => items[i])
}

export function applyMove(state: string, move: Move): string {
  return permute([...state], move).join('')
}

export function applyMoves(state: string, moves: readonly Move[]): string {
  return moves.reduce(applyMove, state)
}

export function invertMove(move: Move): Move {
  if (move.endsWith('2')) return move
  return (move.endsWith("'") ? move[0] : `${move}'`) as Move
}

export const invertMoves = (moves: readonly Move[]) => [...moves].reverse().map(invertMove)

export const isSolved = (state: string) => state === SOLVED

export const FACE_NAMES: Record<Face, string> = {
  U: 'Up', R: 'Right', F: 'Front', D: 'Down', L: 'Left', B: 'Back',
}

/** Layer names and turn directions as seen by someone holding the cube with Front towards them and Up on top. */
const LAYER: Record<Face, { name: string; cw: string; ccw: string }> = {
  U: { name: 'top layer', cw: 'its front edge moves to the left', ccw: 'its front edge moves to the right' },
  D: { name: 'bottom layer', cw: 'its front edge moves to the right', ccw: 'its front edge moves to the left' },
  R: { name: 'right side', cw: 'its front edge moves up', ccw: 'its front edge moves down' },
  L: { name: 'left side', cw: 'its front edge moves down', ccw: 'its front edge moves up' },
  F: { name: 'front face', cw: 'clockwise, like a clock hand', ccw: 'counter-clockwise' },
  B: { name: 'back face', cw: 'its top edge moves to the left', ccw: 'its top edge moves to the right' },
}

export function describeMove(move: Move, colorName?: string): string {
  const layer = LAYER[move[0] as Face]
  const centre = colorName ? ` (${colorName} centre)` : ''
  if (move.endsWith('2')) return `Turn the ${layer.name}${centre} a half turn (180°), either direction.`
  return `Turn the ${layer.name}${centre} a quarter turn: ${move.endsWith("'") ? layer.ccw : layer.cw}.`
}
