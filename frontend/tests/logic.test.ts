import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import fixtures from '../../fixtures/scrambles.json'
import { COLORS, DEFAULT_SCHEME, fromFacelets, predictScheme, toFacelets, type ColorName, type Lab } from '../src/cube/colors'
import { applyMoves, invertMove, isSolved, parseMoves, SOLVED, type Face } from '../src/cube/model'
import { classify, deltaE2000 } from '../src/features/classify'
import { balanceSuggestion, editorReducer, initialEditor, type EditorState, type ScanFace } from '../src/features/editor'
import { computeStates, usePlayer, type Solution } from '../src/features/player'
import { AUTO, autoStart, autoStep, guideRect, looksLikeFace, rotateGrid, suggestCentre, type AutoCapture } from '../src/features/scan'
import type { RGB } from '../src/features/editor'

const nominal = Object.fromEntries(COLORS.map((c) => [c.name, c.nominalLab])) as Record<ColorName, Lab>

describe('integration: real backend (kociemba) solutions on the frontend model', () => {
  it.each(fixtures.scrambles)('solution for "$scramble" solves', ({ state, solution }) => {
    expect(isSolved(applyMoves(state, parseMoves(solution)))).toBe(true)
    expect(isSolved(state)).toBe(false)
  })
})

describe('CIEDE2000 (Sharma et al. 2005 test data)', () => {
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
  ] as [Lab, Lab, number][])('%j vs %j', (a, b, expected) => {
    expect(deltaE2000(a, b)).toBeCloseTo(expected, 3)
    expect(deltaE2000(b, a)).toBeCloseTo(expected, 3)
  })

  it('classifies with a margin-based confidence and flags red/orange ambiguity', () => {
    const sure = classify(nominal.red, nominal)
    expect(sure.color).toBe('red')
    expect(sure.confidence).toBeGreaterThan(0.8)
    const between: Lab = [(nominal.red[0] + nominal.orange[0]) / 2, (nominal.red[1] + nominal.orange[1]) / 2, (nominal.red[2] + nominal.orange[2]) / 2]
    const unsure = classify(between, nominal)
    expect(['red', 'orange']).toContain(unsure.color)
    expect(['red', 'orange']).toContain(unsure.runnerUp)
    expect(unsure.confidence).toBeLessThan(0.35)
  })
})

describe('centre mapping', () => {
  it('maps any centre colour scheme to canonical face letters', () => {
    const scheme: Record<Face, ColorName> = { U: 'yellow', R: 'orange', F: 'blue', D: 'white', L: 'red', B: 'green' }
    const state = fixtures.scrambles[1].state
    expect(toFacelets(fromFacelets(state, scheme))).toEqual({ ok: true, state })
  })

  it('reports unknown stickers and duplicate centres', () => {
    expect(toFacelets(initialEditor().stickers)).toMatchObject({ ok: false, reason: '48 stickers are still unknown.' })
    const s = fromFacelets(SOLVED, DEFAULT_SCHEME)
    s[13] = 'white' // R centre same as U
    expect(toFacelets(s)).toMatchObject({ ok: false, reason: expect.stringContaining('Two centres are white') })
  })
})

function scanOf(state: string, face: Face, shift: (l: Lab) => Lab): ScanFace {
  const base = 'URFDLB'.indexOf(face) * 9
  const cols = [...state.slice(base, base + 9)].map((f) => DEFAULT_SCHEME[f as Face])
  return { lab: cols.map((c) => shift(nominal[c])), rgb: cols.map(() => [0, 0, 0]) }
}

describe('editor + calibration', () => {
  // Warm, dim lighting: far enough from nominal that only session calibration works.
  const warm = ([L, a, b]: Lab): Lab => [L * 0.75, a + 12, b + 18]

  it('reclassifies against scanned centres and preserves manual corrections', () => {
    const state = fixtures.scrambles[0].state
    let s: EditorState = editorReducer(initialEditor(), { type: 'startScan' })
    s = editorReducer(s, { type: 'acceptFace', face: 'F', centre: 'green', scan: scanOf(state, 'F', warm) })
    s = editorReducer(s, { type: 'paint', index: 18, color: 'blue' }) // user correction (deliberately "wrong")
    for (const f of ['R', 'B', 'L', 'U', 'D'] as Face[]) {
      s = editorReducer(s, { type: 'acceptFace', face: f, centre: DEFAULT_SCHEME[f], scan: scanOf(state, f, warm) })
    }
    expect(s.stickers[18]).toBe('blue') // manual edit survived five reclassifications
    s = editorReducer(s, { type: 'paint', index: 18, color: DEFAULT_SCHEME[state[18] as Face] })
    expect(toFacelets(s.stickers)).toEqual({ ok: true, state })
    expect(s.reviewed).toBe(false)
  })

  it('rejects a duplicate centre colour on accept', () => {
    let s = editorReducer(initialEditor(), { type: 'startScan' })
    s = editorReducer(s, { type: 'acceptFace', face: 'F', centre: 'green', scan: scanOf(SOLVED, 'F', (l) => l) })
    const again = editorReducer(s, { type: 'acceptFace', face: 'R', centre: 'green', scan: scanOf(SOLVED, 'R', (l) => l) })
    expect(again).toBe(s)
  })

  it('locked centres cannot be painted', () => {
    let s = editorReducer(initialEditor(), { type: 'lockCentres', locked: true })
    s = editorReducer(s, { type: 'paint', index: 4, color: 'blue' })
    expect(s.stickers[4]).toBe('white')
  })

  it('example scramble is a full, legal cube', () => {
    const s = editorReducer(initialEditor(), { type: 'loadExample' })
    const r = toFacelets(s.stickers)
    expect(r.ok).toBe(true)
  })
})

const lerp = (a: Lab, b: Lab, t: number): Lab => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Lab

/** Scan all six faces of `state`; `labAt(index, colour)` gives each sticker's measurement. */
function scanAll(state: string, labAt: (i: number, c: ColorName) => Lab): EditorState {
  let s = editorReducer(initialEditor(), { type: 'startScan' })
  for (const f of ['F', 'R', 'B', 'L', 'U', 'D'] as Face[]) {
    const base = 'URFDLB'.indexOf(f) * 9
    const cols = [...state.slice(base, base + 9)].map((x) => DEFAULT_SCHEME[x as Face])
    s = editorReducer(s, { type: 'acceptFace', face: f, centre: DEFAULT_SCHEME[f], scan: { lab: cols.map((c, i) => labAt(base + i, c)), rgb: cols.map(() => [0, 0, 0]) } })
  }
  return s
}

describe('calibration refinement and balancing', () => {
  const state = fixtures.scrambles[3].state
  const orangeIdx = [...state].flatMap((x, i) => (x === 'L' && i !== 40 ? [i] : [])).slice(0, 2)

  it('uses all stickers of a colour once six faces are scanned (a misleading centre is outvoted)', () => {
    // Red centre has a glossy logo and reads orange-ish; two orange stickers read reddish.
    const labAt = (i: number, c: ColorName): Lab =>
      i === 13 ? lerp(nominal.red, nominal.orange, 0.3) : orangeIdx.includes(i) ? lerp(nominal.orange, nominal.red, 0.45) : nominal[c]
    // Control: matching against centres only gets these stickers wrong.
    const centreOnly = { ...nominal, red: labAt(13, 'red') }
    for (const i of orangeIdx) expect(classify(labAt(i, 'orange'), centreOnly).color).toBe('red')
    const s = scanAll(state, labAt)
    expect(toFacelets(s.stickers)).toEqual({ ok: true, state })
  })

  it('suggests a 9-of-each fix, marks changed stickers, keeps user edits', () => {
    const [odd] = orangeIdx
    const s = scanAll(state, (i, c) => (i === odd ? lerp(nominal.orange, nominal.red, 0.7) : nominal[c]))
    expect(s.stickers[odd]).toBe('red') // misread: 10 red, 8 orange
    const fixed = balanceSuggestion(s)!
    expect(toFacelets(fixed.stickers)).toEqual({ ok: true, state })
    expect(fixed.confidence[odd]).toBe(0) // ringed for review
    expect(fixed.confidence.filter((c) => c === 0)).toHaveLength(1)
    expect(fixed.reviewed).toBe(false)
    // Not offered before all faces are scanned.
    expect(balanceSuggestion(editorReducer(initialEditor(), { type: 'startScan' }))).toBeNull()
  })
})

describe('colour scheme prediction', () => {
  it('rotates the standard scheme to the chosen grip', () => {
    expect(predictScheme('white', 'green')).toEqual(DEFAULT_SCHEME)
    expect(predictScheme('yellow', 'blue')).toEqual({ U: 'yellow', F: 'blue', R: 'red', L: 'orange', D: 'white', B: 'green' })
    expect(predictScheme('white', 'red')).toMatchObject({ R: 'blue', L: 'green', B: 'orange', D: 'yellow' })
    expect(predictScheme('white', 'yellow')).toBeNull() // opposite faces
    expect(predictScheme('red', 'red')).toBeNull()
  })
})

describe('scan helpers', () => {
  it('rotates a grid clockwise and back', () => {
    const g = [0, 1, 2, 3, 4, 5, 6, 7, 8]
    expect(rotateGrid(g, 1)).toEqual([6, 3, 0, 7, 4, 1, 8, 5, 2])
    expect(rotateGrid(g, 3)).toEqual([2, 5, 8, 1, 4, 7, 0, 3, 6])
    expect(rotateGrid(rotateGrid(g, 1), 3)).toEqual(g)
    expect(rotateGrid(g, 4)).toEqual(g)
  })

  it('guide square is centred in video pixel coordinates', () => {
    expect(guideRect(1280, 720)).toEqual({ x: 424, y: 144, size: 432 })
    expect(guideRect(480, 640)).toEqual({ x: 96, y: 176, size: 288 })
  })

  it('suggests unused centre colours', () => {
    expect(suggestCentre(nominal.red, [])).toBe('red')
    expect(suggestCentre(nominal.red, ['red'])).not.toBe('red')
  })
})

describe('playback', () => {
  const moves = parseMoves(fixtures.scrambles[0].solution)
  const solution: Solution = { start: fixtures.scrambles[0].state, moves, alreadySolved: false }

  it('computeStates: index 0 is the start, N is solved', () => {
    const states = computeStates(solution.start, moves)
    expect(states).toHaveLength(moves.length + 1)
    expect(states[0]).toBe(solution.start)
    expect(isSolved(states[moves.length])).toBe(true)
  })

  it('cursor only advances when the turn completes; prev/goto/restart are exact', () => {
    const { result, rerender } = renderHook(({ s }) => usePlayer(s), { initialProps: { s: solution as Solution | null } })
    act(() => result.current.next())
    expect(result.current.cursor).toBe(0)
    const id = result.current.pending!.id
    act(() => result.current.next()) // ignored while a turn is running
    expect(result.current.pending!.id).toBe(id)
    act(() => result.current.onTurnDone(id))
    expect(result.current.cursor).toBe(1)
    expect(result.current.state).toBe(applyMoves(solution.start, moves.slice(0, 1)))

    act(() => result.current.prev())
    expect(result.current.pending!.move).toBe(invertMove(moves[0]))
    act(() => result.current.onTurnDone(result.current.pending!.id))
    expect(result.current.cursor).toBe(0)

    act(() => result.current.goto(5))
    expect(result.current.state).toBe(applyMoves(solution.start, moves.slice(0, 5)))
    act(() => result.current.next())
    const stale = result.current.pending!.id
    act(() => result.current.restart()) // cancels the running turn
    act(() => result.current.onTurnDone(stale)) // late completion is ignored
    expect(result.current.cursor).toBe(0)
    expect(result.current.pending).toBeNull()

    act(() => result.current.goto(moves.length))
    expect(result.current.finalSolved).toBe(true)
    rerender({ s: null }) // new/cleared solution resets playback
    expect(result.current.cursor).toBe(0)
  })
})

describe('auto capture', () => {
  const faceA: RGB[] = [[200, 30, 40], [240, 240, 235], [20, 140, 70], [250, 120, 20], [30, 70, 190], [240, 210, 20], [20, 140, 70], [240, 240, 235], [200, 30, 40]]
  const faceB: RGB[] = faceA.map(([r, g, b]) => [b, r, g] as RGB)
  const jitter = (cells: RGB[], d: number) => cells.map((c) => c.map((v) => v + d) as RGB)
  const run = (s: AutoCapture, frames: RGB[][], t0 = 0) => {
    let cur = s
    const fired: number[] = []
    frames.forEach((f, i) => {
      const r = autoStep(cur, f, t0 + i * 250)
      cur = r.next
      if (r.fire) fired.push(i)
    })
    return { cur, fired }
  }

  it('fires once the face has been still for a second, despite small noise', () => {
    const frames = Array.from({ length: 8 }, (_, i) => jitter(faceA, i % 2 ? 6 : -6))
    const { fired } = run(autoStart(true), frames)
    // first frame has nothing to compare with; still from frame 1, so 1 s later is frame 5
    expect(fired).toEqual([1 + AUTO.stillMs / 250])
  })

  it('does not capture the same face twice; fires again only after the cube moved', () => {
    const still = Array.from({ length: 12 }, () => faceA)
    const first = run(autoStart(true), still)
    expect(first.fired).toHaveLength(1)
    const again = run(first.cur, still)
    expect(again.fired).toEqual([])
    const moved = run(again.cur, [faceB, ...Array.from({ length: 6 }, () => faceB)])
    expect(moved.fired).toEqual([1 + AUTO.stillMs / 250])
  })

  it('waits while the cube is moving', () => {
    const shaky = Array.from({ length: 12 }, (_, i) => (i % 2 ? faceA : faceB))
    expect(run(autoStart(true), shaky).fired).toEqual([])
  })

  it('ignores views that do not look like a cube face', () => {
    const wall = Array.from({ length: 9 }, () => [110, 105, 100] as RGB)
    expect(looksLikeFace(wall)).toBe(false)
    expect(looksLikeFace(faceA)).toBe(true)
    expect(run(autoStart(true), Array.from({ length: 10 }, () => wall)).fired).toEqual([])
  })
})
