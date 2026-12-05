import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { ApiError, health, solveCube } from './api/client'
import { CameraScanner } from './components/CameraScanner'
import { ColorPalette } from './components/ColorPalette'
import { CubeNet } from './components/CubeNet'
import { CubeViewer } from './components/CubeViewer'
import { SolutionPlayer } from './components/SolutionPlayer'
import { centreColors, COLOR_BY_NAME, COLORS, toFacelets, type ColorName } from './cube/colors'
import { FACES, type Face } from './cube/model'
import { UNCERTAIN_BELOW } from './features/classify'
import { balanceSuggestion, EXAMPLE_SCRAMBLE, editorReducer, initialEditor, scannedCount } from './features/editor'
import { SPEEDS, usePlayer, type Solution } from './features/player'
import { prefersReducedMotion, useTheme, type Theme } from './features/theme'

const UNKNOWN_HEX = '#3f3f46'
const card = 'rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/60'
const btn = 'rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-800'

type SolveStatus = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; code: string; message: string }
const PHYSICAL_ERRORS = ['INVALID_CUBIES', 'EDGE_FLIP', 'CORNER_TWIST', 'PARITY_MISMATCH', 'COLOR_COUNT']

export default function App() {
  const [theme, setTheme] = useTheme()
  const [editor, dispatch] = useReducer(editorReducer, undefined, initialEditor)
  const [mode, setMode] = useState<'manual' | 'camera'>('manual')
  const [brush, setBrush] = useState<ColorName | null>('white')
  const [status, setStatus] = useState<SolveStatus>({ kind: 'idle' })
  const [solution, setSolution] = useState<Solution | null>(null)
  const [backend, setBackend] = useState<'checking' | 'online' | 'offline'>('checking')
  const request = useRef(0)
  const player = usePlayer(solution)

  useEffect(() => {
    health().then(() => setBackend('online'), () => setBackend('offline'))
  }, [])

  // Any sticker edit invalidates the solution and any in-flight solve request.
  useEffect(() => {
    request.current++
    setSolution(null)
    setStatus({ kind: 'idle' })
  }, [editor.stickers])

  const facelets = useMemo(() => toFacelets(editor.stickers), [editor.stickers])
  const scheme = useMemo(() => centreColors(editor.stickers), [editor.stickers])
  const scanned = scannedCount(editor)
  const needsReview = scanned > 0 && !editor.reviewed
  const uncertain = useMemo(
    () => editor.confidence.map((c, i) => c !== null && c < UNCERTAIN_BELOW && !editor.manual[i]),
    [editor.confidence, editor.manual],
  )
  const counts = useMemo(() => {
    const m = new Map<ColorName | null, number>()
    editor.stickers.forEach((s) => m.set(s, (m.get(s) ?? 0) + 1))
    return m
  }, [editor.stickers])

  const canBalance = scanned === 6 && !(counts.get(null) ?? 0) && COLORS.some((c) => counts.get(c.name) !== 9)
    && balanceSuggestion(editor) !== null

  const solve = async () => {
    if (!facelets.ok || needsReview || status.kind === 'loading') return
    const id = ++request.current
    setStatus({ kind: 'loading' })
    try {
      const r = await solveCube(facelets.state)
      if (id !== request.current) return // the cube was edited meanwhile: ignore stale result
      setSolution({ start: facelets.state, moves: r.moves, alreadySolved: r.alreadySolved })
      setStatus({ kind: 'idle' })
    } catch (e) {
      if (id !== request.current) return
      const err = e instanceof ApiError ? e : new ApiError('UNKNOWN', 'Unexpected error while solving.')
      setStatus({ kind: 'error', code: err.code, message: err.message })
    }
  }

  const hexOfFace = (f: Face) => (scheme[f] ? COLOR_BY_NAME[scheme[f]!].hex : UNKNOWN_HEX)
  const viewColors = useMemo(
    () => (solution && player.state
      ? [...player.state].map((f) => hexOfFace(f as Face))
      : editor.stickers.map((c) => (c ? COLOR_BY_NAME[c].hex : UNKNOWN_HEX))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [solution, player.state, editor.stickers],
  )
  const netStickers = solution && player.state
    ? [...player.state].map((f) => scheme[f as Face] ?? null)
    : editor.stickers
  const nextMove = player.pending?.move ?? (solution && player.cursor < player.n ? solution.moves[player.cursor] : null)
  const colorNames = Object.fromEntries(FACES.map((f) => [f, scheme[f] ? COLOR_BY_NAME[scheme[f]!].label.toLowerCase() : undefined]))

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
          <svg viewBox="0 0 24 24" className="size-7" aria-hidden>
            <rect x="2" y="2" width="20" height="20" rx="4" className="fill-zinc-900 dark:fill-zinc-100" />
            {[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => (
              <rect key={`${r}${c}`} x={4 + c * 5.6} y={4 + r * 5.6} width="4.6" height="4.6" rx="1"
                fill={['#16a34a', '#dc2626', '#facc15', '#2563eb', '#f4f4f5', '#f97316', '#dc2626', '#16a34a', '#2563eb'][r * 3 + c]} />
            )))}
          </svg>
          <h1 className="text-lg font-semibold tracking-tight">CubePilot</h1>
          <span className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400" role="status">
            <span aria-hidden className={`size-2 rounded-full ${backend === 'online' ? 'bg-emerald-500' : backend === 'offline' ? 'bg-red-500' : 'bg-zinc-400'}`} />
            {backend === 'online' ? 'Solver ready' : backend === 'offline' ? 'Backend offline' : 'Connecting…'}
          </span>
          <label className="ml-auto flex items-center gap-2 text-sm">
            <span className="sr-only sm:not-sr-only">Theme</span>
            <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)} className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700">
              <option value="system" className="text-zinc-900">System</option>
              <option value="light" className="text-zinc-900">Light</option>
              <option value="dark" className="text-zinc-900">Dark</option>
            </select>
          </label>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-5 p-4 lg:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
        <section aria-labelledby="input-heading" className={`${card} space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="input-heading" className="text-lg font-semibold">1 · Enter your cube</h2>
            <div role="tablist" aria-label="Input method" className="flex rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
              {(['manual', 'camera'] as const).map((m) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                  className={`rounded-md px-3 py-1 text-sm font-medium capitalize transition ${mode === m ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-600 dark:text-zinc-300'}`}>
                  {m}
                </button>
              ))}
            </div>
          </div>

          {mode === 'camera' && <CameraScanner editor={editor} dispatch={dispatch} />}

          {mode === 'manual' && (
            <p className="text-sm text-zinc-600 dark:text-zinc-300">
              Hold the cube with your chosen Front face towards you and Up on top. Pick a colour, then click stickers.
              Each face in the net is drawn as seen when looking straight at it (U with B above it, D with F above it).
            </p>
          )}

          <div className="overflow-x-auto pb-1">
            <CubeNet
              stickers={editor.stickers}
              onSelect={solution ? undefined : (i) => dispatch({ type: 'paint', index: i, color: brush })}
              uncertain={uncertain}
              centresLocked={editor.centresLocked}
              label="Cube net editor"
            />
          </div>

          <div className="space-y-3">
            <ColorPalette value={brush} onChange={setBrush} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => dispatch({ type: 'lockCentres', locked: !editor.centresLocked })} aria-pressed={editor.centresLocked}>
                {editor.centresLocked ? 'Unlock centres' : 'Lock centres'}
              </button>
              <button type="button" className={btn} onClick={() => dispatch({ type: 'loadExample' })} title={EXAMPLE_SCRAMBLE}>Load example scramble</button>
              <button type="button" className={btn} onClick={() => dispatch({ type: 'reset' })}>Reset</button>
            </div>
            {solution && <p className="text-xs text-zinc-500 dark:text-zinc-400">Editing is paused while a solution is shown. <button type="button" className="underline" onClick={() => setSolution(null)}>Edit cube</button></p>}
          </div>

          <div aria-label="Colour counts" role="list" className="flex flex-wrap gap-1.5 text-xs">
            {COLORS.map((c) => {
              const n = counts.get(c.name) ?? 0
              return (
                <span role="listitem" key={c.name} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${n === 9 ? 'bg-zinc-100 dark:bg-zinc-800' : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'}`}>
                  <span aria-hidden className="size-2.5 rounded-full border border-black/20" style={{ background: c.hex }} />
                  {c.label} {n}/9
                </span>
              )
            })}
            {(counts.get(null) ?? 0) > 0 && <span role="listitem" className="rounded-full bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">Unknown {counts.get(null)}</span>}
            {uncertain.some(Boolean) && <span role="listitem" className="rounded-full bg-fuchsia-100 px-2 py-0.5 text-fuchsia-900 dark:bg-fuchsia-950 dark:text-fuchsia-200">{uncertain.filter(Boolean).length} uncertain (ringed)</span>}
            {scanned > 0 && scanned < 6 && <span role="listitem" className="rounded-full bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">Colours are a rough guess until all 6 faces are scanned</span>}
          </div>
          {canBalance && (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              <p>Some colours don’t appear exactly 9 times, so at least one sticker was misread (often red/orange or white/yellow).
                Fix them with the palette, or let the app suggest the most likely fix.</p>
              <button type="button" className={`${btn} mt-2 bg-white dark:bg-zinc-900`} onClick={() => dispatch({ type: 'balance' })}>
                Suggest a fix: 9 of each colour
              </button>
              <p className="mt-1 text-xs opacity-80">Changed stickers are ringed. Check each one against your cube before solving.</p>
            </div>
          )}

          <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            {scanned > 0 && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-4" checked={editor.reviewed} onChange={(e) => dispatch({ type: 'setReviewed', reviewed: e.target.checked })} />
                I have checked every sticker in the net against my physical cube.
              </label>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={solve}
                disabled={!facelets.ok || needsReview || status.kind === 'loading'}
                className="rounded-xl bg-sky-600 px-5 py-2.5 font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-40">
                {status.kind === 'loading' ? 'Solving…' : 'Solve'}
              </button>
              <p className="text-sm text-zinc-600 dark:text-zinc-300" role="status">
                {!facelets.ok ? facelets.reason : needsReview ? 'Confirm the review checkbox to solve.' : solution ? '' : 'Ready to solve.'}
              </p>
            </div>
            {status.kind === 'error' && (
              <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">
                <p className="font-medium">{status.message}</p>
                <p className="mt-1 text-xs opacity-80">
                  Code: {status.code}
                  {PHYSICAL_ERRORS.includes(status.code) && ' — this cube cannot be reached by turning. Usually a sticker was mis-entered or a face was scanned rotated; compare the net with your cube.'}
                </p>
              </div>
            )}
          </div>
        </section>

        <div className="space-y-5">
          <section aria-labelledby="view-heading" className={card}>
            <h2 id="view-heading" className="mb-2 text-lg font-semibold">2 · Preview</h2>
            <CubeViewer
              colors={viewColors}
              turn={player.pending}
              durationMs={prefersReducedMotion() ? 0 : SPEEDS[player.speed]}
              onTurnDone={player.onTurnDone}
              highlight={nextMove}
              fallback={
                <div className="space-y-2">
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">3D view unavailable (WebGL is off). Showing the flat net instead.</p>
                  <CubeNet stickers={netStickers} label="Current cube state" />
                </div>
              }
            />
          </section>
          <section className={card}>
            {solution ? (
              <SolutionPlayer solution={solution} player={player} colorNames={colorNames} />
            ) : (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">3 · Solve the cube to see step-by-step instructions here.</p>
            )}
          </section>
        </div>
      </main>
      <footer className="mx-auto max-w-7xl px-4 pb-6 text-xs text-zinc-500 dark:text-zinc-400">
        Runs locally. Camera frames are processed only by your local backend and never stored.
      </footer>
    </div>
  )
}
