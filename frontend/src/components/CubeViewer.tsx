import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Face, Move } from '../cube/model'
import { createCubeEngine, type CubeEngine } from '../features/cube3d'
import type { PendingTurn } from '../features/player'

function webglAvailable() {
  try {
    const c = document.createElement('canvas')
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')))
  } catch {
    return false
  }
}

interface Props {
  /** 54 display colours (hex) for the state *before* any pending turn. */
  colors: readonly string[]
  turn: PendingTurn | null
  durationMs: number
  onTurnDone: (id: number) => void
  /** The move being shown or about to be made: its face label is highlighted and a direction ring drawn. */
  highlight: Move | null
  /** Shown instead of the 3D view when WebGL is unavailable. */
  fallback: ReactNode
}

export function CubeViewer({ colors, turn, durationMs, onTurnDone, highlight, fallback }: Props) {
  const mount = useRef<HTMLDivElement>(null)
  const engine = useRef<CubeEngine | null>(null)
  const [has3d, setHas3d] = useState(webglAvailable)
  const latest = useRef({ colors, onTurnDone, durationMs, highlight })
  latest.current = { colors, onTurnDone, durationMs, highlight }

  useEffect(() => {
    if (!has3d || !mount.current) return
    try {
      engine.current = createCubeEngine(mount.current)
      engine.current.setColors(latest.current.colors)
      engine.current.setHighlight((latest.current.highlight?.[0] as Face) ?? null)
      engine.current.setArrow(latest.current.highlight)
    } catch {
      setHas3d(false)
    }
    return () => {
      engine.current?.dispose()
      engine.current = null
    }
  }, [has3d])

  useEffect(() => { engine.current?.setColors(colors) }, [colors])
  useEffect(() => {
    engine.current?.setHighlight((highlight?.[0] as Face) ?? null)
    engine.current?.setArrow(highlight)
  }, [highlight])

  useEffect(() => {
    if (!turn) return
    const e = engine.current
    const ms = latest.current.durationMs // read once: a speed change applies to the next turn
    if (!e) {
      // 2D fallback: no animation, keep the same pacing.
      const t = setTimeout(() => latest.current.onTurnDone(turn.id), ms)
      return () => clearTimeout(t)
    }
    e.turn(turn.move, ms, () => latest.current.onTurnDone(turn.id))
    return () => e.abort() // no-op if the turn already committed
  }, [turn])

  if (!has3d) return <>{fallback}</>
  return (
    <div className="relative">
      <div
        ref={mount}
        className="aspect-square w-full cursor-grab touch-none active:cursor-grabbing [&>canvas]:size-full"
        role="img"
        aria-label="Interactive 3D cube. Drag to orbit, scroll to zoom. Orbiting does not change the cube."
      />
      <button
        type="button"
        onClick={() => engine.current?.resetView()}
        className="absolute right-2 bottom-2 rounded-md border border-zinc-300 bg-white/80 px-2 py-1 text-xs backdrop-blur hover:bg-white dark:border-zinc-700 dark:bg-zinc-900/80 dark:hover:bg-zinc-800"
      >
        Reset view
      </button>
    </div>
  )
}
