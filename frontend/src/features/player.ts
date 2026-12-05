import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyMove, invertMove, isSolved, type Move } from '../cube/model'

export interface Solution {
  start: string
  moves: readonly Move[]
  alreadySolved: boolean
}

/** states[k] = start with the first k moves applied (0 = original, N = final). */
export function computeStates(start: string, moves: readonly Move[]): string[] {
  const out = [start]
  for (const m of moves) out.push(applyMove(out[out.length - 1], m))
  return out
}

export interface PendingTurn { id: number; move: Move; to: number }

export const SPEEDS = { slow: 900, normal: 500, fast: 250 } as const
export type Speed = keyof typeof SPEEDS

/**
 * Playback state. The logical cursor only changes when a turn animation
 * reports completion, so the 3D view can never drift from the model.
 * Pause policy: the turn in progress finishes, then playback stops.
 */
export function usePlayer(solution: Solution | null) {
  const states = useMemo(() => (solution ? computeStates(solution.start, solution.moves) : []), [solution])
  const [cursor, setCursor] = useState(0)
  const [pending, setPending] = useState<PendingTurn | null>(null)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<Speed>('normal')
  const nextId = useRef(1)
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  const n = solution?.moves.length ?? 0

  // New (or cleared) solution: cancel everything.
  useEffect(() => {
    setCursor(0)
    setPending(null)
    setPlaying(false)
  }, [solution])

  const next = useCallback(() => {
    if (!solution || pending || cursor >= n) return
    setPending({ id: nextId.current++, move: solution.moves[cursor], to: cursor + 1 })
  }, [solution, pending, cursor, n])

  const prev = useCallback(() => {
    if (!solution || pending || cursor <= 0) return
    setPending({ id: nextId.current++, move: invertMove(solution.moves[cursor - 1]), to: cursor - 1 })
  }, [solution, pending, cursor])

  const goto = useCallback((k: number) => {
    setPlaying(false)
    setPending(null) // viewer aborts any running turn
    setCursor(Math.max(0, Math.min(n, k)))
  }, [n])

  const onTurnDone = useCallback((id: number) => {
    const p = pendingRef.current
    if (p?.id !== id) return // stale or cancelled turn
    pendingRef.current = null
    setCursor(p.to)
    setPending(null)
  }, [])

  useEffect(() => {
    if (!playing) return
    if (cursor >= n) { setPlaying(false); return }
    if (pending) return
    const t = setTimeout(next, SPEEDS[speed] * 0.25)
    return () => clearTimeout(t)
  }, [playing, pending, cursor, n, next, speed])

  const finalSolved = states.length ? isSolved(states[states.length - 1]) : false
  return {
    states, cursor, pending, playing, speed, n, finalSolved,
    state: states[cursor] ?? null,
    next, prev, goto, onTurnDone, setSpeed,
    restart: () => goto(0),
    play: () => { if (cursor < n) setPlaying(true) },
    pause: () => setPlaying(false),
  }
}
