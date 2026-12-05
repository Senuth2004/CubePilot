import { CENTER_INDICES, FACE_FRAMES, FACES, type Face, type Vec } from './model'

export type ColorName = 'white' | 'yellow' | 'red' | 'orange' | 'green' | 'blue'
export type Lab = [number, number, number]

export interface ColorInfo {
  name: ColorName
  label: string
  /** Short text shown on stickers so colour is never the only cue. */
  short: string
  hex: string
  /** Typical sticker colour under room light; only used as a provisional reference. */
  nominalLab: Lab
}

export const COLORS: readonly ColorInfo[] = [
  { name: 'white', label: 'White', short: 'W', hex: '#f4f4f5', nominalLab: [92, 0, 3] },
  { name: 'yellow', label: 'Yellow', short: 'Y', hex: '#facc15', nominalLab: [85, -3, 75] },
  { name: 'red', label: 'Red', short: 'R', hex: '#dc2626', nominalLab: [45, 62, 42] },
  { name: 'orange', label: 'Orange', short: 'O', hex: '#f97316', nominalLab: [64, 42, 66] },
  { name: 'green', label: 'Green', short: 'G', hex: '#16a34a', nominalLab: [58, -55, 38] },
  { name: 'blue', label: 'Blue', short: 'B', hex: '#2563eb', nominalLab: [40, 15, -62] },
]

export const COLOR_BY_NAME = Object.fromEntries(COLORS.map((c) => [c.name, c])) as Record<ColorName, ColorInfo>

/** Common Western scheme; only a default — the user can change centres. */
export const DEFAULT_SCHEME: Record<Face, ColorName> = {
  U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue',
}

/**
 * Centre colours of a standard-scheme cube held with `up` on top and `front`
 * facing you (the standard scheme rotated). Null if `up`/`front` are opposite
 * or equal in that scheme. Only a prediction: users can override every centre.
 */
export function predictScheme(up: ColorName, front: ColorName): Record<Face, ColorName> | null {
  const dirOf = (c: ColorName) => FACE_FRAMES[FACES.find((f) => DEFAULT_SCHEME[f] === c)!].normal
  const e1 = dirOf(up) // goes to +Y
  const e2 = dirOf(front) // goes to +Z
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  if (dot(e1, e2) !== 0) return null
  const e3: Vec = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]] // goes to +X
  const out = {} as Record<Face, ColorName>
  for (const c of COLORS) {
    const v = dirOf(c.name)
    const image: Vec = [dot(v, e3), dot(v, e1), dot(v, e2)]
    out[FACES.find((f) => dot(FACE_FRAMES[f].normal, image) === 1)!] = c.name
  }
  return out
}

export type Stickers = (ColorName | null)[]

export function centreColors(stickers: Stickers): Partial<Record<Face, ColorName>> {
  const out: Partial<Record<Face, ColorName>> = {}
  FACES.forEach((f, i) => {
    const c = stickers[CENTER_INDICES[i]]
    if (c) out[f] = c
  })
  return out
}

export type FaceletResult = { ok: true; state: string } | { ok: false; reason: string }

/** Map colour labels to canonical face letters via the six centres. */
export function toFacelets(stickers: Stickers): FaceletResult {
  const centres = centreColors(stickers)
  const faceOf = new Map<ColorName, Face>()
  for (const f of FACES) {
    const c = centres[f]
    if (!c) return { ok: false, reason: `The ${f} centre has no colour yet.` }
    if (faceOf.has(c)) return { ok: false, reason: `Two centres are ${c}; each centre must be a different colour.` }
    faceOf.set(c, f)
  }
  const unknown = stickers.filter((s) => s === null).length
  if (unknown) return { ok: false, reason: `${unknown} sticker${unknown > 1 ? 's are' : ' is'} still unknown.` }
  return { ok: true, state: stickers.map((c) => faceOf.get(c!)!).join('') }
}

/** Inverse of toFacelets, using the given face → colour mapping. */
export function fromFacelets(state: string, scheme: Record<Face, ColorName>): Stickers {
  return [...state].map((f) => scheme[f as Face])
}
