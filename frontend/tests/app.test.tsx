import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fixtures from '../../fixtures/scrambles.json'
import App from '../src/App'
import { COLOR_BY_NAME, DEFAULT_SCHEME, type Lab } from '../src/cube/colors'
import { applyMoves, invertMoves, parseMoves, SOLVED, type Face } from '../src/cube/model'
import { EXAMPLE_SCRAMBLE } from '../src/features/editor'
import { rotateGrid } from '../src/features/scan'
import { fakeStream, installMediaDevices } from './helpers'

// Injected frames: the capture step is replaced, everything after it is real.
vi.mock('../src/features/camera', async (orig) => ({
  ...(await orig<typeof import('../src/features/camera')>()),
  captureFace: vi.fn(async () => new Blob(['jpeg'], { type: 'image/jpeg' })),
  samplePreview: vi.fn(() => preview.cells),
}))
const { captureFace } = await import('../src/features/camera')
// Scripted live preview (null = no preview, as in jsdom without canvas).
const preview: { cells: [number, number, number][] | null } = { cells: null }

type Handler = (body: unknown) => { status: number; json: unknown } | Promise<{ status: number; json: unknown }>
let routes: Record<string, Handler>

function json(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body } as Response
}

beforeEach(() => {
  preview.cells = null
  routes = { '/api/health': () => ({ status: 200, json: { status: 'ok' } }) }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const h = routes[url]
    if (!h) throw new TypeError('network')
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body
    const r = await h(body)
    return json(r.status, r.json)
  }))
})
afterEach(() => vi.unstubAllGlobals())

const solveButton = () => screen.getByRole('button', { name: /^solve$/i })

describe('manual flow', () => {
  it('blocks solving while stickers are unknown', () => {
    render(<App />)
    expect(solveButton()).toBeDisabled()
    expect(screen.getByText('48 stickers are still unknown.')).toBeInTheDocument()
  })

  it('solves the example and plays to a verified solved state', async () => {
    const user = userEvent.setup()
    const example = applyMoves(SOLVED, parseMoves(EXAMPLE_SCRAMBLE))
    const sent: unknown[] = []
    routes['/api/solve'] = (body) => {
      sent.push(body)
      return { status: 200, json: { moves: invertMoves(parseMoves(EXAMPLE_SCRAMBLE)), moveCount: 12, alreadySolved: false, algorithm: 'Kociemba two-phase', metric: 'HTM' } }
    }
    render(<App />)
    await user.click(screen.getByRole('button', { name: /load example/i }))
    await user.click(solveButton())
    expect(sent).toEqual([{ state: example }])
    expect(await screen.findByText('Step 1 of 12')).toBeInTheDocument()
    expect(screen.getByText(/Turn the bottom layer \(yellow centre\) a quarter turn: its front edge moves to the right/)).toBeInTheDocument()

    // Orientation check shows the cube as entered; the after-move picture shows the real next state.
    const faceWords = (st: string, f: number) => [...st.slice(f, f + 9)].map((x) => DEFAULT_SCHEME[x as Face]).join(', ')
    expect(screen.getByText(/Before you start: hold your cube exactly like this/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: `Your front face now: ${faceWords(example, 18)}` })).toBeInTheDocument()
    const afterFirst = applyMoves(example, invertMoves(parseMoves(EXAMPLE_SCRAMBLE)).slice(0, 1))
    expect(screen.getByRole('img', { name: `Front (facing you): ${faceWords(afterFirst, 18)}` })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: `Top (back edge at the top): ${faceWords(afterFirst, 0)}` })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Step 2 of 12', {}, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.queryByText(/Before you start/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'End' }))
    expect(screen.getByText(/Solved! Every face is one colour/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Restart' }))
    expect(screen.getByText('Step 1 of 12')).toBeInTheDocument()
  })

  it('never reports success for a sequence that does not solve', async () => {
    const user = userEvent.setup()
    routes['/api/solve'] = () => ({ status: 200, json: { moves: ['R'], moveCount: 1, alreadySolved: false, algorithm: 'x', metric: 'x' } })
    render(<App />)
    await user.click(screen.getByRole('button', { name: /load example/i }))
    await user.click(solveButton())
    await user.click(await screen.findByRole('button', { name: 'End' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/did not produce a solved cube/)
    expect(screen.queryByText(/Solved!/)).not.toBeInTheDocument()
  })

  it('shows backend validation errors', async () => {
    const user = userEvent.setup()
    routes['/api/solve'] = () => ({ status: 422, json: { error: { code: 'EDGE_FLIP', message: 'One edge piece is flipped in place.', issues: [] } } })
    render(<App />)
    await user.click(screen.getByRole('button', { name: /load example/i }))
    await user.click(solveButton())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('One edge piece is flipped in place.')
    expect(alert).toHaveTextContent('EDGE_FLIP')
  })

  it('ignores a solve response that arrives after the cube was edited', async () => {
    const user = userEvent.setup()
    let release!: () => void
    routes['/api/solve'] = () => new Promise((r) => {
      release = () => r({ status: 200, json: { moves: ['R'], moveCount: 1, alreadySolved: false, algorithm: 'x', metric: 'x' } })
    })
    render(<App />)
    await user.click(screen.getByRole('button', { name: /load example/i }))
    await user.click(solveButton())
    expect(screen.getByRole('button', { name: 'Solving…' })).toBeDisabled()
    await user.click(screen.getByRole('radio', { name: /blue/i }))
    await user.click(screen.getByRole('button', { name: /Up face, row 1 column 1:/ }))
    release()
    await waitFor(() => expect(solveButton()).toBeEnabled())
    expect(screen.queryByRole('heading', { name: 'Solution' })).not.toBeInTheDocument()
  })

  it('handles an already-solved cube', async () => {
    const user = userEvent.setup()
    routes['/api/solve'] = () => ({ status: 200, json: { moves: [], moveCount: 0, alreadySolved: true, algorithm: 'x', metric: 'x' } })
    render(<App />)
    // paint every unknown sticker with its centre colour
    for (const f of ['U', 'R', 'F', 'D', 'L', 'B'] as Face[]) {
      await user.click(screen.getByRole('radio', { name: new RegExp(COLOR_BY_NAME[DEFAULT_SCHEME[f]].label) }))
      for (const b of screen.getAllByRole('button', { name: new RegExp(`^${{ U: 'Up', R: 'Right', F: 'Front', D: 'Down', L: 'Left', B: 'Back' }[f]} face.*unknown`) })) fireEvent.click(b)
    }
    await user.click(solveButton())
    expect(await screen.findByText(/already solved/i)).toBeInTheDocument()
  })
})

describe('camera scan → solve (injected frames)', () => {
  it('scans six faces (one captured rotated), calibrates, and sends the exact cube state', async () => {
    const user = userEvent.setup()
    const { state, solution } = fixtures.scrambles[2]
    const warm = ([L, a, b]: Lab): Lab => [L * 0.8, a + 10, b + 15] // dim warm room light
    const order: Face[] = ['F', 'R', 'B', 'L', 'U', 'D']
    const frames = order.map((f) => {
      const base = 'URFDLB'.indexOf(f) * 9
      const cells = [...state.slice(base, base + 9)].map((x, i) => {
        const c = COLOR_BY_NAME[DEFAULT_SCHEME[x as Face]]
        return { index: i, rgb: [i, 0, 0], lab: warm(c.nominalLab), quality: 0.95 }
      })
      // The F face is "held" rotated 90° clockwise; the user must rotate it back.
      return f === 'F' ? rotateGrid(cells, 1).map((c, i) => ({ ...c, index: i })) : cells
    })
    let frame = 0
    routes['/api/scan-face'] = () => ({ status: 200, json: { version: 1, width: 300, height: 300, cells: frames[frame++], warnings: [] } })
    let sent: unknown
    routes['/api/solve'] = (body) => {
      sent = body
      return { status: 200, json: { moves: parseMoves(solution), moveCount: 20, alreadySolved: false, algorithm: 'x', metric: 'x' } }
    }
    const cam = fakeStream()
    installMediaDevices(async () => cam.stream)
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 640 })
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 480 })

    const { container } = render(<App />)
    await user.click(screen.getByRole('tab', { name: 'camera' }))
    await user.click(screen.getByRole('button', { name: 'Begin scanning' }))
    await user.click(screen.getByRole('button', { name: 'Start camera' }))
    await screen.findByText('Camera on')
    fireEvent.loadedMetadata(container.querySelector('video')!)

    for (const f of order) {
      await user.click(await screen.findByRole('button', { name: `Capture ${f}` }))
      const group = await screen.findByRole('group', { name: `Captured ${f} face` })
      if (f === 'F') {
        const firstCell = () => within(group).getByTestId('captured-grid').firstElementChild!.getAttribute('data-rgb')
        expect(firstCell()).toBe('6,0,0') // rotated: bottom-left shows at top-left
        await user.click(within(group).getByRole('button', { name: /counter-clockwise/ }))
        expect(firstCell()).toBe('0,0,0')
      }
      const select = within(group).getByRole('combobox', { name: 'Centre colour' })
      if (!(select as HTMLSelectElement).disabled) await user.selectOptions(select, DEFAULT_SCHEME[f])
      await user.click(within(group).getByRole('button', { name: `Accept ${f}` }))
    }

    expect(captureFace).toHaveBeenLastCalledWith(expect.anything(), { x: 176, y: 96, size: 288 })
    expect(cam.track.stop).toHaveBeenCalled() // camera off after the sixth face
    expect(screen.getByText(/All six faces scanned/)).toBeInTheDocument()
    expect(solveButton()).toBeDisabled() // review required
    await user.click(screen.getByRole('checkbox', { name: /checked every sticker/ }))
    await user.click(solveButton())
    expect(sent).toEqual({ state })
    await user.click(await screen.findByRole('button', { name: 'End' }))
    expect(screen.getByText(/Solved! Every face is one colour/)).toBeInTheDocument()
  })

  it('warns when the wrong face is pointed at the camera, and gives step-by-step directions', async () => {
    const user = userEvent.setup()
    const green = COLOR_BY_NAME.green.nominalLab
    routes['/api/scan-face'] = () => ({ status: 200, json: { version: 1, width: 300, height: 300, warnings: [],
      cells: Array.from({ length: 9 }, (_, i) => ({ index: i, rgb: [0, 150, 70], lab: green, quality: 0.95 })) } })
    installMediaDevices(async () => fakeStream().stream)
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 640 })
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 480 })
    const { container } = render(<App />)
    await user.click(screen.getByRole('tab', { name: 'camera' }))
    expect(screen.getByText(/Right = red, Back = blue, Left = orange, Down = yellow/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Begin scanning' }))
    expect(screen.getByText('Step 1 of 6')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start camera' }))
    await screen.findByText('Camera on')
    fireEvent.loadedMetadata(container.querySelector('video')!)
    await user.click(screen.getByRole('button', { name: 'Capture F' }))
    await user.click(await screen.findByRole('button', { name: 'Accept F' }))

    expect(screen.getByText('Step 2 of 6')).toBeInTheDocument()
    expect(screen.getByText(/Point the red-centre \(Right\) face at the camera/)).toBeInTheDocument()
    expect(screen.getByText(/turn the whole cube a quarter turn to the left/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Capture R' })) // but the green face is shown again
    const group = await screen.findByRole('group', { name: 'Captured R face' })
    expect(within(group).getByRole('combobox', { name: 'Centre colour' })).toHaveValue('red') // predicted, not guessed
    expect(within(group).getByRole('alert')).toHaveTextContent(/looks green, like the F face you already scanned/)
  })

  it('auto-captures a held-still face, then waits for the cube to move to the next face', async () => {
    const user = userEvent.setup()
    const green = COLOR_BY_NAME.green.nominalLab
    let scans = 0
    routes['/api/scan-face'] = () => {
      scans++
      return { status: 200, json: { version: 1, width: 300, height: 300, warnings: [],
        cells: Array.from({ length: 9 }, (_, i) => ({ index: i, rgb: [0, 150, 70], lab: green, quality: 0.95 })) } }
    }
    installMediaDevices(async () => fakeStream().stream)
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 640 })
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 480 })
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 })
    const faceF: [number, number, number][] = Array.from({ length: 9 }, () => [20, 150, 70])
    const faceR: [number, number, number][] = Array.from({ length: 9 }, () => [200, 30, 40])

    const { container } = render(<App />)
    await user.click(screen.getByRole('tab', { name: 'camera' }))
    await user.click(screen.getByRole('button', { name: 'Begin scanning' }))
    await user.click(screen.getByRole('button', { name: 'Start camera' }))
    await screen.findByText('Camera on')
    expect(screen.getByRole('checkbox', { name: 'Auto capture' })).toBeChecked()
    preview.cells = faceF
    fireEvent.loadedMetadata(container.querySelector('video')!)

    // No click on Capture: holding still is enough.
    await user.click(await screen.findByRole('button', { name: 'Accept F' }, { timeout: 3000 }))
    expect(scans).toBe(1)
    // Same face still in view: must not capture again.
    await new Promise((r) => setTimeout(r, 1600))
    expect(scans).toBe(1)
    expect(screen.getByText('Turn the cube to this face…')).toBeInTheDocument()
    // Cube turned to R and held still: captures R.
    preview.cells = faceR
    expect(await screen.findByRole('group', { name: 'Captured R face' }, { timeout: 3000 })).toBeInTheDocument()
    expect(scans).toBe(2)
  }, 10000)
})
