import { describe, expect, it } from 'vitest'
import fixtures from '../../fixtures/scrambles.json'
import {
  applyMove, applyMoves, CENTER_INDICES, describeMove, invertMoves, isSolved, MOVES, parseMoves, permute, SOLVED,
  type Move,
} from '../src/cube/model'

// Widely published single-turn facelet strings (same reference as backend tests).
const KNOWN: Record<string, string> = {
  U: 'UUUUUUUUUBBBRRRRRRRRRFFFFFFDDDDDDDDDFFFLLLLLLLLLBBBBBB',
  R: 'UUFUUFUUFRRRRRRRRRFFDFFDFFDDDBDDBDDBLLLLLLLLLUBBUBBUBB',
  F: 'UUUUUULLLURRURRURRFFFFFFFFFRRRDDDDDDLLDLLDLLDBBBBBBBBB',
}

// Published example from the kociemba README (external reference).
const README_STATE = 'DRLUUBFBRBLURRLRUBLRDDFDLFUFUFFDBRDUBRUFLLFDDBFLUBLRBD'
const README_SOLUTION = "D2 R' D' F2 B D R2 D2 R' F2 D' F2 U' B2 L2 U2 D R2 U"

const ids = Array.from({ length: 54 }, (_, i) => i)

describe('cube model', () => {
  it.each(Object.entries(KNOWN))('%s matches the reference facelet string', (m, expected) => {
    expect(applyMove(SOLVED, m as Move)).toBe(expected)
  })

  it('tracks individual stickers correctly (asymmetric fixture)', () => {
    // U clockwise, seen from above: back-left U corner sticker (0) goes to back-right (2),
    // and the front-top-left F sticker (18) goes to the Left face (36).
    const u = permute(ids, 'U')
    expect(u.indexOf(0)).toBe(2)
    expect(u.indexOf(18)).toBe(36)
    // R clockwise: F's top-right sticker (20) goes up to U's top-right (2).
    const r = permute(ids, 'R')
    expect(r.indexOf(20)).toBe(2)
    // U's top-right (2) goes to the Back face's bottom-left (51).
    expect(r.indexOf(2)).toBe(51)
    // R face itself rotates: its top-left sticker (9) moves to its top-right (11).
    expect(r.indexOf(9)).toBe(11)
  })

  it.each(MOVES)('%s: quarter^4 / half^2 / inverse are identity and centres stay put', (m) => {
    const inv = invertMoves([m])
    expect(applyMoves(SOLVED, [m, ...inv])).toBe(SOLVED)
    const reps = m.endsWith('2') ? 2 : 4
    expect(permute(ids, m).length).toBe(54)
    let p = ids
    for (let i = 0; i < reps; i++) p = permute(p, m)
    expect(p).toEqual(ids)
    const once = permute(ids, m)
    for (const c of CENTER_INDICES) expect(once[c]).toBe(c)
  })

  it.each(fixtures.scrambles)('reproduces backend fixture for "$scramble"', ({ scramble, state }) => {
    const moves = parseMoves(scramble)
    expect(applyMoves(SOLVED, moves)).toBe(state)
    expect(applyMoves(state, invertMoves(moves))).toBe(SOLVED)
  })

  it('solves the kociemba README example with its published solution', () => {
    expect(isSolved(applyMoves(README_STATE, parseMoves(README_SOLUTION)))).toBe(true)
  })

  it('rejects invalid move tokens', () => {
    expect(() => parseMoves('R U X')).toThrow()
    expect(() => parseMoves("R3")).toThrow()
    expect(parseMoves('  R  U2 ')).toEqual(['R', 'U2'])
  })

  it('plain-English directions (holding Front towards you, Up on top) match the model', () => {
    const faceOf = (i: number) => 'URFDLB'[Math.floor(i / 9)]
    const dest = (m: Move, sticker: number) => faceOf(permute(ids, m).indexOf(sticker))
    // [move, sticker on the edge the text talks about, face it must move onto, word in the text]
    const cases: [Move, number, string, string][] = [
      ['U', 19, 'L', 'front edge moves to the left'], ["U'", 19, 'R', 'front edge moves to the right'],
      ['D', 25, 'R', 'front edge moves to the right'], ["D'", 25, 'L', 'front edge moves to the left'],
      ['R', 23, 'U', 'front edge moves up'], ["R'", 23, 'D', 'front edge moves down'],
      ['L', 21, 'D', 'front edge moves down'], ["L'", 21, 'U', 'front edge moves up'],
      ['B', 1, 'L', 'top edge moves to the left'], ["B'", 1, 'R', 'top edge moves to the right'],
      ['F', 7, 'R', 'clockwise'], ["F'", 7, 'L', 'counter-clockwise'], // U bottom edge goes right on F clockwise
    ]
    for (const [m, sticker, face, words] of cases) {
      expect(dest(m, sticker)).toBe(face)
      expect(describeMove(m)).toContain(words)
    }
    expect(describeMove('R2', 'red')).toBe('Turn the right side (red centre) a half turn (180°), either direction.')
  })
})
