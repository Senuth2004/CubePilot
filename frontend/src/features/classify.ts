import type { ColorName, Lab } from '../cube/colors'

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/**
 * CIEDE2000 colour difference (Sharma et al. 2005). Better than ΔE76 at red vs orange.
 * `kL` > 1 weights lightness less (the standard parametric factor).
 */
export function deltaE2000([L1, a1, b1]: Lab, [L2, a2, b2]: Lab, kL = 1): number {
  const C1 = Math.hypot(a1, b1)
  const C2 = Math.hypot(a2, b2)
  const Cbar7 = ((C1 + C2) / 2) ** 7
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)))
  const a1p = (1 + G) * a1
  const a2p = (1 + G) * a2
  const C1p = Math.hypot(a1p, b1)
  const C2p = Math.hypot(a2p, b2)
  const h = (b: number, a: number) => (b === 0 && a === 0 ? 0 : (deg(Math.atan2(b, a)) + 360) % 360)
  const h1p = h(b1, a1p)
  const h2p = h(b2, a2p)

  const dLp = L2 - L1
  const dCp = C2p - C1p
  let dhp = 0
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p
    if (dhp > 180) dhp -= 360
    else if (dhp < -180) dhp += 360
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2))

  const Lbp = (L1 + L2) / 2
  const Cbp = (C1p + C2p) / 2
  let hbp = h1p + h2p
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbp /= 2
    else hbp = h1p + h2p < 360 ? (hbp + 360) / 2 : (hbp - 360) / 2
  }
  const T = 1 - 0.17 * Math.cos(rad(hbp - 30)) + 0.24 * Math.cos(rad(2 * hbp))
    + 0.32 * Math.cos(rad(3 * hbp + 6)) - 0.2 * Math.cos(rad(4 * hbp - 63))
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2))
  const Cbp7 = Cbp ** 7
  const Rc = 2 * Math.sqrt(Cbp7 / (Cbp7 + 25 ** 7))
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2)
  const Sc = 1 + 0.045 * Cbp
  const Sh = 1 + 0.015 * Cbp * T
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc
  return Math.sqrt((dLp / (kL * Sl)) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh))
}

export interface Classification {
  color: ColorName
  /** Heuristic in 0..1 (margin to the runner-up and absolute closeness). Not a probability. */
  confidence: number
  /** Closest other colour, so the UI can say e.g. "red or orange?". */
  runnerUp: ColorName
}

export const UNCERTAIN_BELOW = 0.35

/** Webcam auto-exposure shifts brightness between captures far more than hue, so lightness counts half. */
export const LIGHTNESS_WEIGHT = 2
export const stickerDistance = (a: Lab, b: Lab) => deltaE2000(a, b, LIGHTNESS_WEIGHT)

export function classify(lab: Lab, refs: Partial<Record<ColorName, Lab>>): Classification {
  const ranked = (Object.entries(refs) as [ColorName, Lab][])
    .map(([color, ref]) => ({ color, d: stickerDistance(lab, ref) }))
    .sort((x, y) => x.d - y.d)
  if (ranked.length < 2) throw new Error('need at least two reference colours')
  const [best, second] = ranked
  const margin = (second.d - best.d) / (second.d + best.d + 1e-9)
  const closeness = Math.max(0, 1 - best.d / 30)
  return { color: best.color, runnerUp: second.color, confidence: Math.min(1, margin * 1.5) * (0.5 + 0.5 * closeness) }
}
