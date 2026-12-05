import type { KeyboardEvent } from 'react'
import { COLOR_BY_NAME, type ColorName } from '../cube/colors'
import { describeMove, type Face } from '../cube/model'
import { SPEEDS, type Solution, type Speed, type usePlayer } from '../features/player'

interface Props {
  solution: Solution
  player: ReturnType<typeof usePlayer>
  colorNames: Partial<Record<Face, string>>
}

const btn = 'rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-800'

/** One face of a state as a small 3x3 grid, in the solver's colours. */
function FaceGrid({ state, face, colorNames, label }: { state: string; face: Face; colorNames: Props['colorNames']; label: string }) {
  const base = 'URFDLB'.indexOf(face) * 9
  return (
    <figure className="space-y-1">
      <div role="img" aria-label={`${label}: ${[...state.slice(base, base + 9)].map((f) => colorNames[f as Face] ?? 'unknown').join(', ')}`}
        className="grid w-fit grid-cols-3 gap-0.5 rounded bg-zinc-900 p-0.5">
        {[...state.slice(base, base + 9)].map((f, i) => {
          const c = colorNames[f as Face] as ColorName | undefined
          return <span key={i} className="size-5 rounded-[2px]" style={{ background: c ? COLOR_BY_NAME[c].hex : '#3f3f46' }} />
        })}
      </div>
      <figcaption className="text-xs text-zinc-500 dark:text-zinc-400">{label}</figcaption>
    </figure>
  )
}

function turnGlyph(move: string) {
  return move.endsWith('2') ? '⟳ 180°' : move.endsWith("'") ? '↺ 90°' : '↻ 90°'
}

export function SolutionPlayer({ solution, player: p, colorNames }: Props) {
  const { moves } = solution
  if (solution.alreadySolved) {
    return (
      <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
        This cube is already solved — no moves needed.
      </p>
    )
  }

  const busy = !!p.pending
  const shownIndex = p.pending ? (p.pending.to > p.cursor ? p.cursor : p.cursor - 1) : p.cursor
  const atEnd = p.cursor === p.n && !busy
  const current = moves[shownIndex]

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'SELECT') return
    if (e.key === 'ArrowRight') { e.preventDefault(); p.next() }
    if (e.key === 'ArrowLeft') { e.preventDefault(); p.prev() }
  }

  return (
    <section aria-labelledby="solution-heading" onKeyDown={onKey} className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="solution-heading" className="text-lg font-semibold">Solution</h2>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {moves.length} moves · face-turn metric · Kociemba two-phase (short, not guaranteed optimal)
        </p>
      </div>

      {p.cursor === 0 && !busy && (
        <div className="rounded-xl bg-sky-50 p-3 text-sm text-sky-950 dark:bg-sky-950 dark:text-sky-100">
          <p className="font-medium">Before you start: hold your cube exactly like this</p>
          <p className="mt-1">
            The <strong>{colorNames.F ?? 'front'}</strong> centre faces you and the <strong>{colorNames.U ?? 'top'}</strong> centre is on top.
            Keep holding it this way for the whole solve; only turn the layers you are told to.
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-4">
            <FaceGrid state={solution.start} face="F" colorNames={colorNames} label="Your front face now" />
            <FaceGrid state={solution.start} face="U" colorNames={colorNames} label="Your top face now (back edge at the top)" />
            <p className="max-w-56 text-xs">If your cube doesn’t match, the cube was entered differently. Re-check it before you turn anything.</p>
          </div>
        </div>
      )}

      <div aria-live="polite" className="min-h-[4.5rem] rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
        {atEnd ? (
          p.finalSolved ? (
            <p className="font-medium text-emerald-700 dark:text-emerald-400">Solved! Every face is one colour.</p>
          ) : (
            <p role="alert" className="font-medium text-red-700 dark:text-red-400">
              Developer error: the move sequence did not produce a solved cube. Please report this; do not trust these moves.
            </p>
          )
        ) : (
          <>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">Step {shownIndex + 1} of {moves.length}</p>
            <p className="flex items-center gap-3">
              <span className="font-mono text-2xl font-bold">{current}</span>
              <span aria-hidden className="text-sky-600 dark:text-sky-400">{turnGlyph(current)}</span>
              <span>{describeMove(current, colorNames[current[0] as Face])}</span>
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <p className="max-w-56 text-sm">After this move, your cube should look like this. If it doesn’t, undo your last turn (turn it back the other way).</p>
              <FaceGrid state={p.states[shownIndex + 1]} face="F" colorNames={colorNames} label="Front (facing you)" />
              <FaceGrid state={p.states[shownIndex + 1]} face="U" colorNames={colorNames} label="Top (back edge at the top)" />
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} onClick={p.restart} disabled={p.cursor === 0 && !busy}>Restart</button>
        <button type="button" className={btn} onClick={p.prev} disabled={busy || p.cursor === 0} aria-keyshortcuts="ArrowLeft">Previous</button>
        {p.playing ? (
          <button type="button" className={`${btn} min-w-20`} onClick={p.pause}>Pause</button>
        ) : (
          <button type="button" className={`${btn} min-w-20 border-sky-600 bg-sky-600 text-white hover:bg-sky-700 dark:border-sky-600 dark:hover:bg-sky-500`} onClick={p.play} disabled={p.cursor >= p.n}>Play</button>
        )}
        <button type="button" className={btn} onClick={p.next} disabled={busy || p.cursor >= p.n} aria-keyshortcuts="ArrowRight">Next</button>
        <label className="ml-auto flex items-center gap-2 text-sm">
          Speed
          <select
            value={p.speed}
            onChange={(e) => p.setSpeed(e.target.value as Speed)}
            className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
          >
            {(Object.keys(SPEEDS) as Speed[]).map((s) => <option key={s} value={s} className="text-zinc-900">{s}</option>)}
          </select>
        </label>
      </div>

      <ol aria-label="Moves (select one to jump to the cube state before it)" className="flex flex-wrap gap-1.5">
        {moves.map((m, i) => {
          const state = i < p.cursor ? 'done' : i === shownIndex ? 'current' : 'todo'
          return (
            <li key={i}>
              <button
                type="button"
                onClick={() => p.goto(i)}
                aria-current={state === 'current' ? 'step' : undefined}
                aria-label={`Move ${i + 1}: ${m}${state === 'done' ? ' (done)' : ''}`}
                className={`min-w-11 rounded-md px-2 py-1 font-mono text-sm transition ${
                  state === 'current'
                    ? 'bg-sky-600 text-white'
                    : state === 'done'
                      ? 'bg-zinc-100 text-zinc-400 line-through dark:bg-zinc-800 dark:text-zinc-500'
                      : 'bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700'
                }`}
              >
                <span className="mr-1 text-[10px] opacity-60">{i + 1}</span>{m}
              </button>
            </li>
          )
        })}
        <li>
          <button type="button" onClick={() => p.goto(p.n)} className="rounded-md px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            End
          </button>
        </li>
      </ol>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        The 3D cube is shown the way you hold it: front towards you, top up. The blue ring goes around the layer to turn and its arrows show the direction.
        Tip: ← / → step through moves.
      </p>
    </section>
  )
}
