import { useEffect, useRef, useState, type Dispatch } from 'react'
import { ApiError, scanFace, type ScanCell, type Issue } from '../api/client'
import { COLOR_BY_NAME, COLORS, predictScheme, type ColorName, type Lab } from '../cube/colors'
import { CENTER_INDICES, FACE_NAMES, FACES, type Face } from '../cube/model'
import { captureFace, samplePreview, useCamera } from '../features/camera'
import { classify } from '../features/classify'
import { acceptProblem, scannedCount, type EditorAction, type EditorState } from '../features/editor'
import { autoStart, autoStep, guideRect, rotateGrid, SCAN_GUIDE, SCAN_ORDER, suggestCentre } from '../features/scan'
import type { RGB } from '../features/editor'

interface Props {
  editor: EditorState
  dispatch: Dispatch<EditorAction>
}

interface Capture { cells: ScanCell[]; warnings: Issue[]; rotation: number; centre: ColorName }

const btn = 'rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-800'
const primary = 'rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-40'

function Swatch({ color, label }: { color: ColorName | null; label: string }) {
  const info = color ? COLOR_BY_NAME[color] : null
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="inline-block size-3.5 rounded-sm border border-black/20" style={{ background: info?.hex ?? '#71717a' }} />
      {label}
    </span>
  )
}

export function CameraScanner({ editor, dispatch }: Props) {
  const cam = useCamera()
  const video = useRef<HTMLVideoElement>(null)
  const [videoSize, setVideoSize] = useState<[number, number] | null>(null)
  // Resume with the colours of an earlier session if F/U were already scanned.
  const [setup, setSetup] = useState<{ front: ColorName; top: ColorName }>(() => ({
    front: (editor.scans.F && editor.stickers[22]) || 'green',
    top: (editor.scans.U && editor.stickers[4]) || 'white',
  }))
  const [started, setStarted] = useState(() => scannedCount(editor) > 0)
  const [face, setFace] = useState<Face>(() => SCAN_ORDER.find((f) => !editor.scans[f]) ?? 'F')
  const [capture, setCapture] = useState<Capture | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<RGB[] | null>(null)
  const [auto, setAuto] = useState(true)
  const [autoInfo, setAutoInfo] = useState({ armed: true, progress: 0 })
  const autoRef = useRef(autoStart(true))
  const captureRef = useRef<() => void>(() => {})

  const scheme = predictScheme(setup.top, setup.front)
  const centreOf = (f: Face): ColorName | null =>
    editor.stickers[CENTER_INDICES[FACES.indexOf(f)]] ?? scheme?.[f] ?? (f === 'F' ? setup.front : f === 'U' ? setup.top : null)
  const colourWord = (f: Face) => {
    const c = centreOf(f)
    return c ? COLOR_BY_NAME[c].label.toLowerCase() : null
  }
  const describe = (f: Face) => {
    const c = colourWord(f)
    return c ? `${c}-centre (${FACE_NAMES[f]})` : FACE_NAMES[f]
  }
  /** How to move the whole cube to reach this step (scan order F, R, B, L, U, D). */
  const howToGetHere = (f: Face) => {
    const prev: Partial<Record<Face, Face>> = { R: 'F', B: 'R', L: 'B' }
    if (f === 'F') return `Hold the cube so the ${describe('F')} face points at the camera and the ${describe('U')} face is on top.`
    if (prev[f]) return `Starting from the ${describe(prev[f]!)} face, keep the ${describe('U')} face on top and turn the whole cube a quarter turn to the left (like a turntable). The ${describe(f)} face now points at the camera.`
    if (f === 'U') return `Go back to the start (${describe('F')} facing the camera, ${describe('U')} on top), then tip the top of the cube towards the camera. The ${describe('U')} face now points at the camera and the ${describe('B')} face is on top.`
    return `Go back to the start (${describe('F')} facing the camera, ${describe('U')} on top), then tip the bottom of the cube towards the camera. The ${describe('D')} face now points at the camera and the ${describe('F')} face is on top.`
  }
  /** What the captured middle sticker looks like, using centres already scanned in this session as references. */
  const looksLike = (lab: Lab): ColorName => {
    const refs = Object.fromEntries(COLORS.map((c) => [c.name, c.nominalLab])) as Record<ColorName, Lab>
    for (const f of FACES) if (f !== face && editor.scans[f] && centreOf(f)) refs[centreOf(f)!] = editor.scans[f]!.lab[4]
    return classify(lab, refs).color
  }

  useEffect(() => {
    if (video.current) video.current.srcObject = cam.stream
    if (!cam.stream) setVideoSize(null)
  }, [cam.stream])

  // Throttled (4 Hz) in-browser preview, also driving auto capture; stops whenever the camera is not live.
  useEffect(() => {
    if (cam.status !== 'live' || !videoSize || capture || busy) return
    const canvas = document.createElement('canvas')
    const rect = guideRect(...videoSize)
    const t = setInterval(() => {
      if (!video.current || video.current.readyState < 2) return
      const cells = samplePreview(canvas, video.current, rect)
      if (!cells) return
      setPreview(cells)
      if (!auto) return
      const r = autoStep(autoRef.current, cells, performance.now())
      autoRef.current = r.next
      setAutoInfo({ armed: r.next.armed || r.fire, progress: r.progress })
      if (r.fire) captureRef.current()
    }, 250)
    return () => clearInterval(t)
  }, [cam.status, videoSize, capture, busy, auto])

  const begin = () => {
    if (setup.front === setup.top) { setError('Front and Up must be different colours.'); return }
    dispatch({ type: 'startScan' })
    setStarted(true)
    setFace('F')
    setError(null)
  }

  const doCapture = async () => {
    if (!video.current || !videoSize || busy) return
    autoRef.current = { ...autoRef.current, armed: false, stableSince: null } // wait for the cube to move before auto-capturing again
    setAutoInfo({ armed: false, progress: 0 })
    setBusy(true)
    setError(null)
    try {
      const blob = await captureFace(video.current, guideRect(...videoSize))
      const res = await scanFace(blob)
      const used = FACES.filter((f) => f !== face).map(centreOf).filter((c): c is ColorName => !!c)
      setCapture({ cells: res.cells, warnings: res.warnings, rotation: 0, centre: centreOf(face) ?? suggestCentre(res.cells[4].lab, used) })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Capture failed. Try again.')
      autoRef.current = autoStart(true)
    } finally {
      setBusy(false)
    }
  }
  captureRef.current = doCapture
  const rearm = () => { autoRef.current = autoStart(true); setAutoInfo({ armed: true, progress: 0 }) }

  const accept = () => {
    if (!capture) return
    const problem = acceptProblem(editor, face, capture.centre)
    if (problem) { setError(problem); return }
    const cells = rotateGrid(capture.cells, capture.rotation)
    dispatch({ type: 'acceptFace', face, centre: capture.centre, scan: { lab: cells.map((c) => c.lab), rgb: cells.map((c) => c.rgb) } })
    setCapture(null)
    setError(null)
    const remaining = SCAN_ORDER.filter((f) => f !== face && !editor.scans[f])
    if (remaining.length) setFace(remaining[0])
    else cam.stop() // all six faces captured: turn the camera off
  }

  if (!started) {
    return (
      <div className="space-y-4">
        <p className="text-sm">
          Pick how you will hold the cube. The face pointing at you is <strong>Front</strong>, the face on top is <strong>Up</strong>.
          Keep this grip in mind — you will rotate the <em>whole</em> cube between scans, never individual layers.
        </p>
        <p className="rounded-lg bg-zinc-100 p-2 text-sm dark:bg-zinc-800">
          <strong>Scrambled cube?</strong> A face is named by its <em>centre</em> sticker (the middle one), which never moves.
          “Green front” means: point the face whose <em>middle</em> sticker is green at the camera, whatever colours surround it,
          and turn the cube so the face with the white middle is on top.
        </p>
        <div className="flex flex-wrap gap-4">
          {(['front', 'top'] as const).map((k) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              {k === 'front' ? 'Front centre colour' : 'Up centre colour'}
              <select
                value={setup[k]}
                onChange={(e) => setSetup({ ...setup, [k]: e.target.value as ColorName })}
                className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
              >
                {COLORS.map((c) => <option key={c.name} value={c.name} className="text-zinc-900">{c.label}</option>)}
              </select>
            </label>
          ))}
        </div>
        {scheme ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            On a standard cube this means: Right = {colourWord('R')}, Back = {colourWord('B')}, Left = {colourWord('L')}, Down = {colourWord('D')}.
            The app will tell you which colour to point at the camera at every step.
          </p>
        ) : (
          <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            On a standard cube {setup.front} and {setup.top} are not neighbouring faces, so they can’t be Front and Up together.
            Pick two colours whose faces touch. (If your cube uses an unusual colour scheme you can continue and confirm each centre yourself.)
          </p>
        )}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <button type="button" className={primary} onClick={begin}>Begin scanning</button>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">Starting a scan clears the current net.</p>
      </div>
    )
  }

  const guide = SCAN_GUIDE[face]
  const rect = videoSize ? guideRect(...videoSize) : null
  const shown = capture ? rotateGrid(capture.cells, capture.rotation) : null
  const done = scannedCount(editor)

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Face to scan" className="flex flex-wrap gap-1.5">
        {SCAN_ORDER.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={f === face}
            onClick={() => { setFace(f); setCapture(null); setError(null); rearm() }}
            className={`rounded-md px-2.5 py-1 text-sm font-medium ${f === face ? 'bg-sky-600 text-white' : 'bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700'}`}
          >
            {f}{editor.scans[f] ? ' ✓' : ''}
          </button>
        ))}
        <span className="ml-auto self-center text-sm text-zinc-500 dark:text-zinc-400">{done}/6 scanned</span>
      </div>

      <div className="flex flex-wrap items-start gap-4 rounded-xl bg-zinc-100 p-3 dark:bg-zinc-900">
        <div aria-hidden className="grid grid-cols-[auto_auto] grid-rows-[auto_auto] gap-1 text-[11px]">
          <div className="rounded border border-dashed border-zinc-400 px-1 py-0.5 text-center"><Swatch color={centreOf(guide.top)} label={`${guide.top} on top`} /></div>
          <div />
          <div className="grid size-16 place-items-center rounded-md border-2 text-base font-bold" style={{ borderColor: centreOf(face) ? COLOR_BY_NAME[centreOf(face)!].hex : '#71717a' }}>{face}</div>
          <div className="self-center rounded border border-dashed border-zinc-400 px-1 py-0.5"><Swatch color={centreOf(guide.right)} label={`${guide.right} right`} /></div>
        </div>
        <div className="min-w-0 flex-1 space-y-1 text-sm">
          <p className="text-xs font-semibold tracking-wide text-sky-700 uppercase dark:text-sky-400">
            Step {SCAN_ORDER.indexOf(face) + 1} of 6{editor.scans[face] ? ' · already scanned (capture again to replace it)' : ''}
          </p>
          <p className="font-medium">Point the {describe(face)} face at the camera.</p>
          <p>{howToGetHere(face)}</p>
          <p>Check: the {describe(guide.top)} face is on <strong>top</strong> and the {describe(guide.right)} face is on the <strong>right</strong>.</p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">Turn the whole cube only. Never twist a layer during scanning.</p>
        </div>
      </div>

      <details className="rounded-xl border border-zinc-200 p-3 text-sm dark:border-zinc-800">
        <summary className="cursor-pointer font-medium">Tips for accurate colours</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-700 dark:text-zinc-300">
          <li><strong>Light:</strong> bright, even light from the front or above (daylight from a window you face, or a ceiling light). No window or lamp behind the cube, no lamp reflecting straight off the stickers.</li>
          <li><strong>Distance:</strong> about 20–30 cm from the camera, so the face fills the white square and the grid lines sit on the black gaps between stickers.</li>
          <li><strong>Flat:</strong> face the camera square-on; don’t tilt the cube.</li>
          <li><strong>Fingers:</strong> hold the cube by the edges of the faces that are <em>not</em> being scanned. Keep fingers and shadows off the face.</li>
          <li><strong>Wait a second:</strong> after moving the cube the webcam re-adjusts brightness. Capture when the live preview stops changing and shows the right colours.</li>
          <li><strong>Red vs orange</strong> is the hardest pair. Daylight works best; avoid yellowish bulbs if you can.</li>
        </ul>
      </details>

      <div className="flex flex-wrap items-center gap-2">
        {cam.status === 'live' || cam.status === 'starting' ? (
          <button type="button" className={btn} onClick={cam.stop}>Stop camera</button>
        ) : (
          <button type="button" className={primary} onClick={() => cam.start()}>Start camera</button>
        )}
        {cam.devices.length > 1 && (
          <label className="flex items-center gap-2 text-sm">
            Camera
            <select
              value={cam.deviceId}
              onChange={(e) => cam.start(e.target.value)}
              className="max-w-48 rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
            >
              {cam.devices.map((d, i) => <option key={d.deviceId} value={d.deviceId} className="text-zinc-900">{d.label || `Camera ${i + 1}`}</option>)}
            </select>
          </label>
        )}
        <span role="status" className="text-sm text-zinc-500 dark:text-zinc-400">
          {cam.status === 'starting' ? 'Waiting for camera permission…' : cam.status === 'live' ? 'Camera on' : 'Camera off'}
        </span>
      </div>
      {cam.error && <p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">{cam.error}</p>}

      <div className={cam.stream ? 'grid gap-3 sm:grid-cols-[1fr_auto]' : 'hidden'}>
        <div className="relative w-full overflow-hidden rounded-xl bg-black" style={{ aspectRatio: videoSize ? `${videoSize[0]} / ${videoSize[1]}` : '4 / 3' }}>
          {/* Not mirrored on purpose: what you see is exactly what is sampled. */}
          <video
            ref={video}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => setVideoSize([e.currentTarget.videoWidth, e.currentTarget.videoHeight])}
            className="absolute inset-0 size-full object-contain"
          />
          {rect && videoSize && (
            <svg viewBox={`0 0 ${videoSize[0]} ${videoSize[1]}`} preserveAspectRatio="xMidYMid meet" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
              <rect x={rect.x} y={rect.y} width={rect.size} height={rect.size} fill="none" stroke="white" strokeWidth={rect.size / 100} />
              {[1, 2].map((k) => (
                <g key={k} stroke="white" strokeOpacity={0.7} strokeWidth={rect.size / 200}>
                  <line x1={rect.x + (k * rect.size) / 3} y1={rect.y} x2={rect.x + (k * rect.size) / 3} y2={rect.y + rect.size} />
                  <line x1={rect.x} y1={rect.y + (k * rect.size) / 3} x2={rect.x + rect.size} y2={rect.y + (k * rect.size) / 3} />
                </g>
              ))}
              <text x={rect.x + rect.size / 2} y={rect.y - rect.size / 30} fill="white" fontSize={rect.size / 14} textAnchor="middle">
                ▲ {colourWord(guide.top) ?? guide.top} on top
              </text>
            </svg>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Live preview</p>
          <div aria-hidden className="grid w-fit grid-cols-3 gap-0.5 rounded bg-black p-0.5">
            {(preview?.map((c) => `rgb(${c.join(',')})`) ?? Array(9).fill('#3f3f46')).map((c, i) => <span key={i} className="size-6 rounded-sm" style={{ background: c }} />)}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={auto} onChange={(e) => { setAuto(e.target.checked); rearm() }} />
            Auto capture
          </label>
          {auto && cam.status === 'live' && !capture && (
            <div role="status" className="w-36 space-y-1 text-xs text-zinc-600 dark:text-zinc-400">
              <p>{busy ? 'Capturing…' : !autoInfo.armed ? 'Turn the cube to this face…' : autoInfo.progress > 0 ? 'Hold still…' : 'Hold the face still inside the square'}</p>
              <div className="h-1.5 overflow-hidden rounded bg-zinc-200 dark:bg-zinc-700" aria-hidden>
                <div className="h-full bg-sky-500 transition-[width]" style={{ width: `${Math.round(autoInfo.progress * 100)}%` }} />
              </div>
            </div>
          )}
          <button type="button" className={`${primary} w-full`} onClick={doCapture} disabled={busy || cam.status !== 'live' || !videoSize || !!capture}>
            {busy ? 'Reading…' : `Capture ${face}`}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}

      {capture && shown && (
        <div className="space-y-3 rounded-xl border border-sky-300 p-3 dark:border-sky-800" aria-label={`Captured ${face} face`} role="group">
          <p className="text-sm font-medium">Compare this with your cube before accepting:</p>
          <ul className="list-disc pl-5 text-sm text-zinc-700 dark:text-zinc-300">
            <li>The top-left square matches the top-left sticker you see in the camera (if not, use Rotate).</li>
            <li>The middle square is the {colourWord(face) ?? 'expected'} centre, and the {describe(guide.top)} face was on top.</li>
            <li>Colours look dimmer on camera than in real life. That’s fine; they’re compared with each other, not with the screen.</li>
          </ul>
          {(() => {
            const seen = looksLike(capture.cells[4].lab)
            if (seen === capture.centre) return null
            const other = FACES.find((f) => f !== face && editor.scans[f] && centreOf(f) === seen)
            return (
              <p role="alert" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                The middle sticker looks <strong>{seen}</strong>{other ? `, like the ${other} face you already scanned` : ''}, but this step expects
                <strong> {capture.centre}</strong>. Check that the {capture.centre}-centre face is pointing at the camera, then Retake.
                {face !== 'F' && face !== 'U' && ' If the middle sticker really is a different colour, choose it under Centre colour.'}
              </p>
            )
          })()}
          <div className="flex flex-wrap items-start gap-4">
            <div className="grid grid-cols-3 gap-0.5 rounded bg-black p-0.5" data-testid="captured-grid">
              {shown.map((c, i) => (
                <span
                  key={i}
                  title={`Cell ${i + 1}: quality ${c.quality.toFixed(2)}`}
                  className={`size-9 rounded-sm ${c.quality < 0.5 ? 'ring-2 ring-fuchsia-500' : ''}`}
                  style={{ background: `rgb(${c.rgb.join(',')})` }}
                  data-rgb={c.rgb.join(',')}
                />
              ))}
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex gap-2">
                <button type="button" className={btn} onClick={() => setCapture({ ...capture, rotation: capture.rotation + 3 })} aria-label="Rotate captured grid counter-clockwise">⟲ Rotate</button>
                <button type="button" className={btn} onClick={() => setCapture({ ...capture, rotation: capture.rotation + 1 })} aria-label="Rotate captured grid clockwise">⟳ Rotate</button>
              </div>
              <label className="flex items-center gap-2">
                Centre colour
                <select
                  value={capture.centre}
                  disabled={face === 'F' || face === 'U'}
                  onChange={(e) => setCapture({ ...capture, centre: e.target.value as ColorName })}
                  className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
                >
                  {COLORS.map((c) => <option key={c.name} value={c.name} className="text-zinc-900">{c.label}</option>)}
                </select>
              </label>
              {(face === 'F' || face === 'U') && <p className="text-xs text-zinc-500 dark:text-zinc-400">Set by your Front/Up choice.</p>}
            </div>
          </div>
          {capture.warnings.length > 0 && (
            <ul className="list-disc pl-5 text-sm text-amber-800 dark:text-amber-300">
              {capture.warnings.map((w) => <li key={w.code}>{w.message}</li>)}
            </ul>
          )}
          <div className="flex gap-2">
            <button type="button" className={primary} onClick={accept}>Accept {face}</button>
            <button type="button" className={btn} onClick={() => { setCapture(null); rearm() }}>Retake</button>
          </div>
        </div>
      )}

      {done === 6 && !capture && (
        <p className="rounded-lg bg-sky-50 p-2 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-100">
          All six faces scanned and the camera is off. Review the net below: fix highlighted (uncertain) stickers with the palette, then confirm and solve.
        </p>
      )}
      <button type="button" className="text-xs text-zinc-500 underline dark:text-zinc-400" onClick={() => { cam.stop(); setStarted(false); setCapture(null) }}>
        Start over with a new orientation
      </button>
    </div>
  )
}
