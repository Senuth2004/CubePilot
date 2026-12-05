import {
  COLORS, DEFAULT_SCHEME, fromFacelets, type ColorName, type Lab, type Stickers,
} from '../cube/colors'
import { applyMoves, CENTER_INDICES, FACES, parseMoves, SOLVED, type Face } from '../cube/model'
import { classify, stickerDistance } from './classify'

export type RGB = [number, number, number]
export interface ScanFace { lab: Lab[]; rgb: RGB[] }

export interface EditorState {
  stickers: Stickers
  /** Set by the user; never overwritten by reclassification. */
  manual: boolean[]
  confidence: (number | null)[]
  runnerUp: (ColorName | null)[]
  scans: Partial<Record<Face, ScanFace>>
  centresLocked: boolean
  /** Scanned data must be reviewed by the user before solving. */
  reviewed: boolean
}

export type EditorAction =
  | { type: 'paint'; index: number; color: ColorName | null }
  | { type: 'lockCentres'; locked: boolean }
  | { type: 'reset' }
  | { type: 'startScan' }
  | { type: 'loadExample' }
  | { type: 'acceptFace'; face: Face; centre: ColorName; scan: ScanFace }
  | { type: 'setReviewed'; reviewed: boolean }
  | { type: 'balance' }

export const EXAMPLE_SCRAMBLE = "R U R' U' F2 D L' B2 U' R2 B D'"

const centreIndex = (f: Face) => CENTER_INDICES[FACES.indexOf(f)]
const blank = <T,>(v: T) => Array<T>(54).fill(v)

export function initialEditor(): EditorState {
  const stickers: Stickers = blank(null)
  FACES.forEach((f) => (stickers[centreIndex(f)] = DEFAULT_SCHEME[f]))
  return {
    stickers, manual: blank(false), confidence: blank(null), runnerUp: blank(null),
    scans: {}, centresLocked: false, reviewed: false,
  }
}

export const scannedCount = (s: EditorState) => Object.keys(s.scans).length

/** Returns an error message if the face cannot be accepted with this centre colour. */
export function acceptProblem(s: EditorState, face: Face, centre: ColorName): string | null {
  const clash = FACES.find((f) => f !== face && s.stickers[centreIndex(f)] === centre && (s.scans[f] || s.centresLocked))
  return clash ? `The ${clash} face already has a ${centre} centre. Each centre must be a different colour — check the colour or rescan ${clash}.` : null
}

type Refs = Record<ColorName, Lab>

/** Every scanned sticker with its measurement; `fixed` = centre or user-set (never relabelled). */
function scannedItems(s: EditorState) {
  return FACES.filter((f) => s.scans[f]).flatMap((f) =>
    s.scans[f]!.lab.map((lab, i) => {
      const idx = FACES.indexOf(f) * 9 + i
      return { idx, lab, fixed: i === 4 || s.manual[idx] }
    }))
}

const median = (v: number[]) => {
  const x = [...v].sort((a, b) => a - b)
  const m = x.length >> 1
  return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2
}

/** Scanned centres are the references; colours not scanned yet fall back to nominal values. */
function centreRefs(s: EditorState): Refs {
  const refs = Object.fromEntries(COLORS.map((c) => [c.name, c.nominalLab])) as Refs
  for (const f of FACES) {
    const c = s.stickers[centreIndex(f)]
    if (c && s.scans[f]) refs[c] = s.scans[f]!.lab[4]
  }
  return refs
}

/** Median of every scanned sticker currently labelled each colour (robust to a logo or glare on one centre). */
function memberRefs(s: EditorState): Refs {
  const refs = centreRefs(s)
  const items = scannedItems(s)
  for (const c of COLORS) {
    const labs = items.filter((it) => s.stickers[it.idx] === c.name).map((it) => it.lab)
    if (labs.length) refs[c.name] = [0, 1, 2].map((k) => median(labs.map((l) => l[k]))) as Lab
  }
  return refs
}

function labelWith(s: EditorState, refs: Refs): EditorState {
  const stickers = [...s.stickers]
  const confidence = [...s.confidence]
  const runnerUp = [...s.runnerUp]
  for (const it of scannedItems(s)) {
    if (it.fixed) continue
    const r = classify(it.lab, refs)
    stickers[it.idx] = r.color
    confidence[it.idx] = r.confidence
    runnerUp[it.idx] = r.runnerUp
  }
  return { ...s, stickers, confidence, runnerUp }
}

/**
 * Session calibration. First pass: compare with the scanned centres. Once all
 * six faces are in, refine a few times using all stickers of each colour
 * (including the user's corrections) as the reference.
 */
export function reclassify(s: EditorState): EditorState {
  if (!scannedCount(s)) return s
  let cur = labelWith(s, centreRefs(s))
  if (scannedCount(s) === 6) for (let i = 0; i < 4; i++) cur = labelWith(cur, memberRefs(cur))
  return cur
}

/**
 * Optional fix when colour counts are off: reassign the automatically read
 * stickers so each colour appears 9 times, keeping centres and user edits.
 * Changed stickers get confidence 0 so the UI rings them for review.
 * Returns null when not applicable (not fully scanned, or user edits already exceed 9).
 */
export function balanceSuggestion(s: EditorState): EditorState | null {
  if (scannedCount(s) !== 6) return null
  const refs = memberRefs(s)
  const items = scannedItems(s)
  const capacity = Object.fromEntries(COLORS.map((c) => [c.name, 9])) as Record<ColorName, number>
  for (const it of items) if (it.fixed && s.stickers[it.idx]) capacity[s.stickers[it.idx]!]--
  if (Object.values(capacity).some((n) => n < 0)) return null

  // Greedy by regret: settle the sticker that would lose most by not getting its best free colour.
  const free = items.filter((it) => !it.fixed).map((it) => ({ ...it, d: COLORS.map((c) => stickerDistance(it.lab, refs[c.name])) }))
  const stickers = [...s.stickers]
  const confidence = [...s.confidence]
  const runnerUp = [...s.runnerUp]
  while (free.length) {
    let pick = 0, pickColor = 0, pickRegret = -1
    free.forEach((it, n) => {
      const open = COLORS.map((_, k) => ({ k, d: it.d[k] })).filter(({ k }) => capacity[COLORS[k].name] > 0).sort((a, b) => a.d - b.d)
      const regret = open.length > 1 ? open[1].d - open[0].d : Infinity
      if (regret > pickRegret) { pick = n; pickColor = open[0].k; pickRegret = regret }
    })
    const [it] = free.splice(pick, 1)
    const color = COLORS[pickColor].name
    capacity[color]--
    if (stickers[it.idx] !== color) {
      runnerUp[it.idx] = stickers[it.idx]
      stickers[it.idx] = color
      confidence[it.idx] = 0
    }
  }
  return { ...s, stickers, confidence, runnerUp, reviewed: false }
}

export function editorReducer(s: EditorState, a: EditorAction): EditorState {
  switch (a.type) {
    case 'paint': {
      const isCentre = (CENTER_INDICES as readonly number[]).includes(a.index)
      if (isCentre && s.centresLocked) return s
      const stickers = [...s.stickers]
      const manual = [...s.manual]
      const confidence = [...s.confidence]
      stickers[a.index] = a.color
      manual[a.index] = a.color !== null
      confidence[a.index] = null
      // Re-calibrate: a corrected sticker (or centre) sharpens that colour's reference.
      return reclassify({ ...s, stickers, manual, confidence, reviewed: false })
    }
    case 'lockCentres':
      return { ...s, centresLocked: a.locked }
    case 'reset':
      return initialEditor()
    case 'startScan':
      return { ...initialEditor(), stickers: blank(null), centresLocked: true }
    case 'loadExample': {
      const state = applyMoves(SOLVED, parseMoves(EXAMPLE_SCRAMBLE))
      return { ...initialEditor(), stickers: fromFacelets(state, DEFAULT_SCHEME), manual: blank(true), centresLocked: true }
    }
    case 'acceptFace': {
      if (acceptProblem(s, a.face, a.centre)) return s
      const base = FACES.indexOf(a.face) * 9
      const stickers = [...s.stickers]
      const manual = [...s.manual]
      const confidence = [...s.confidence]
      for (let i = 0; i < 9; i++) {
        manual[base + i] = false // a rescan replaces earlier corrections on this face only
        confidence[base + i] = null
      }
      stickers[base + 4] = a.centre
      manual[base + 4] = true
      return reclassify({
        ...s, stickers, manual, confidence, centresLocked: true, reviewed: false,
        scans: { ...s.scans, [a.face]: a.scan },
      })
    }
    case 'setReviewed':
      return { ...s, reviewed: a.reviewed }
    case 'balance':
      return balanceSuggestion(s) ?? s
  }
}
