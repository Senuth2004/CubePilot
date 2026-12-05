import { COLORS, type ColorName, type Lab } from '../cube/colors'
import type { Face } from '../cube/model'
import { stickerDistance } from './classify'
import type { RGB } from './editor'

export const SCAN_ORDER: readonly Face[] = ['F', 'R', 'B', 'L', 'U', 'D']

/**
 * Which centre must be at the top / right of the camera image for each face.
 * With this orientation the image's row-major cells equal the facelet order
 * of that face, so no remapping is needed (see docs/cube-conventions.md).
 */
export const SCAN_GUIDE: Record<Face, { top: Face; right: Face }> = {
  F: { top: 'U', right: 'R' },
  R: { top: 'U', right: 'B' },
  B: { top: 'U', right: 'L' },
  L: { top: 'U', right: 'F' },
  U: { top: 'B', right: 'R' },
  D: { top: 'F', right: 'R' },
}

/** Rotate a row-major 3x3 grid by 90° clockwise `turns` times. */
export function rotateGrid<T>(cells: readonly T[], turns: number): T[] {
  let out = [...cells]
  for (let t = 0; t < ((turns % 4) + 4) % 4; t++) {
    out = out.map((_, i) => out[(2 - (i % 3)) * 3 + Math.floor(i / 3)])
  }
  return out
}

/**
 * Square guide in *video pixel* coordinates. The overlay SVG uses the same
 * viewBox as the video's intrinsic size, so overlay and crop always agree
 * regardless of CSS scaling or letterboxing.
 */
export function guideRect(videoWidth: number, videoHeight: number, fraction = 0.6) {
  const size = Math.round(Math.min(videoWidth, videoHeight) * fraction)
  return { x: Math.round((videoWidth - size) / 2), y: Math.round((videoHeight - size) / 2), size }
}

/** Suggest a centre colour from nominal values, preferring colours not yet used. */
export function suggestCentre(lab: Lab, used: ColorName[]): ColorName {
  const pool = COLORS.filter((c) => !used.includes(c.name))
  const candidates = pool.length ? pool : COLORS
  return candidates.reduce((best, c) =>
    stickerDistance(lab, c.nominalLab) < stickerDistance(lab, best.nominalLab) ? c : best).name
}

/** Auto-capture tuning (preview values are 0-255 averages of 5x5 patches, sampled 4x a second). */
export const AUTO = { stillMs: 1000, still: 18, moved: 40 }
export interface AutoCapture { last: RGB[] | null; stableSince: number | null; armed: boolean }
export const autoStart = (armed: boolean): AutoCapture => ({ last: null, stableSince: null, armed })

/** All nine cells look like stickers: clearly coloured, or bright (white). Rejects dark/grey backgrounds. */
export function looksLikeFace(cells: RGB[]) {
  return cells.every((c) => Math.max(...c) - Math.min(...c) >= 50 || Math.min(...c) >= 140)
}

/**
 * One preview tick. Fires once the view has been still for AUTO.stillMs and looks like a face.
 * After firing it is disarmed until the picture changes a lot (the cube was turned to another face),
 * so the same face is never captured twice in a row.
 */
export function autoStep(s: AutoCapture, cells: RGB[], now: number): { next: AutoCapture; fire: boolean; progress: number } {
  const diff = s.last ? Math.max(...cells.flatMap((c, i) => c.map((v, k) => Math.abs(v - s.last![i][k])))) : Infinity
  const armed = s.armed || (s.last !== null && diff >= AUTO.moved)
  const stableSince = diff <= AUTO.still ? (s.stableSince ?? now) : null
  const ready = armed && stableSince !== null && looksLikeFace(cells)
  const progress = ready ? Math.min(1, (now - stableSince) / AUTO.stillMs) : 0
  if (ready && progress >= 1) return { next: { last: cells, stableSince: null, armed: false }, fire: true, progress: 1 }
  return { next: { last: cells, stableSince, armed }, fire: false, progress }
}
