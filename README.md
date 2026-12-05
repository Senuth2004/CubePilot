# CubePilot

A local web app that solves a real 3×3 Rubik's Cube. Enter the colours by
hand or scan the six faces with your laptop webcam, fix anything that was
misread, then follow an animated 3D solution one move at a time.

- Runs entirely on your machine: no accounts, cloud services, paid APIs or GPU.
- Uses Kociemba's two-phase algorithm (usually around 20 moves; short but
  not guaranteed optimal).
- Checks that the cube can physically exist. A mistyped sticker produces a
  clear error, never a bogus solution.

## Requirements

- Python 3.12+ (tested with **3.14**, Fedora's system Python), with `gcc`
  available so `kociemba` can build its C extension.
- Node.js 20.19+ or 22.12+ (tested with **Node 24**) and npm.
- A modern browser (Firefox or Chromium) with WebGL. Without WebGL you get a
  2D fallback.

## Quick start (one command)

```bash
./start.sh
```

On the first run it creates the Python environment and installs all packages,
which takes a minute or two. After that it starts in a few seconds. It opens
**<http://localhost:5173>** in your browser. Press **Ctrl+C** in the terminal
to stop everything.

- Packages are reinstalled only when `backend/requirements.txt` or
  `frontend/package-lock.json` change.
- Ports in use? `CUBEPILOT_API_PORT=8001 CUBEPILOT_WEB_PORT=5174 ./start.sh`
- Don't open a browser: `CUBEPILOT_NO_BROWSER=1 ./start.sh`

## Install and run manually (two terminals, for development)

Terminal 1 (backend, from the project root):

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Terminal 2 (frontend, from the project root):

```bash
cd frontend
npm ci
npm run dev
```

Open **<http://localhost:5173>**. The header should say **Solver ready**. The
frontend proxies `/api` to the backend on `127.0.0.1:8000`, and the backend
only listens on your own machine.

## Using it

### Manual entry
1. Hold the cube with your chosen **Front** face towards you and **Up** on top.
2. The centres start as white-top / green-front (a common scheme). If your
   cube differs, pick a colour and click the centres, then press
   **Lock centres**.
3. Pick a colour in the palette and click stickers. In the net each face is
   drawn as seen looking straight at it: U has B at its top edge, D has F at
   its top edge.
4. When all 54 are filled, press **Solve**.

To try it without a cube, press **Load example scramble**.

### Camera scanning
1. Switch to **Camera** and choose your Front and Up centre colours, then
   **Begin scanning** and **Start camera** (the browser asks for permission).
2. For each face, follow the on-screen guide for which face points at the
   camera and which centre is on top and on the right. Fill the white square
   and **hold still for about a second**. With **Auto capture** on (the
   default) it captures by itself. It won't capture again until you turn the
   cube to the next face. You can also press **Capture** yourself.
3. Compare the captured 3×3 with your cube. Rotate it with ⟲/⟳ if needed,
   confirm the centre colour, then **Accept**.
4. After all six faces the camera switches off. Stickers ringed in pink are
   uncertain. Check the whole net, fix stickers with the palette, tick
   *"I have checked every sticker…"*, then **Solve**.

See [docs/camera-testing.md](docs/camera-testing.md) for the exact grip for
each face and a physical test checklist.

### Following the solution
1. **Hold the cube the way you entered it** (Front centre towards you, Up
   centre on top) and keep holding it that way for the whole solve. The
   "Before you start" panel shows what your front and top faces must look
   like; if they don't match, fix the input first.
2. Each step tells you which layer to turn **from your point of view**, e.g.
   *"Turn the right side (red centre) a quarter turn: its front edge moves
   up"* or *"Turn the back face: its top edge moves to the left"*. In the 3D
   cube a blue ring goes around that layer, and its arrows show the direction.
3. After each step, compare your cube with the small "After this move" front
   and top pictures. If they differ, undo your last turn and try again; one
   wrong turn breaks every later step.
4. Use **Next / Previous / Play / Restart**, click any move to jump to it, or
   press ← / →. Dragging the 3D cube only changes the view (**Reset view**
   returns to the front view). "Solved!" appears only if the final state
   really is solved.

## Checks

```bash
# Backend (from backend/, venv active)
python -m pytest

# Frontend (from frontend/)
npm run lint        # oxlint
npm run typecheck   # tsc -b
npm run test        # vitest (unit, UI, injected-frame scan flow)
npm run build       # production build into frontend/dist
```

## How it works (beginner version)

- **Cube state.** The cube is stored as a 54-letter string such as
  `UUUUUUUUURRR…`. Each letter names the *face whose centre has that colour*
  (U = same colour as the Up centre), not a colour. That's why any colour
  scheme works. Details and diagrams: [docs/cube-conventions.md](docs/cube-conventions.md).
- **Validation.** The backend breaks the stickers into the 8 corner and 12
  edge pieces and checks the rules a real cube always obeys. Every piece must
  exist exactly once. Edge flips must add up to an even number. Corner twists
  must add up to a multiple of 3. Corner and edge swaps must have matching
  parity. Breaking any rule means a sticker was entered wrongly.
- **Solving.** [Kociemba's two-phase algorithm](https://kociemba.org/cube.htm)
  first brings the cube into a special subgroup where edges and corners are
  oriented and the middle-layer edges are in their slice. In phase two it
  solves the rest using only U, D and half turns of the other faces. CubePilot
  uses the existing [`kociemba`](https://github.com/muodov/kociemba) package
  and doesn't reimplement the algorithm. The backend then replays the answer
  on its own cube model to confirm it really solves the cube.
- **Two independent cube models.** The backend uses Kociemba's piece tables.
  The frontend computes moves from 3D geometry by rotating sticker coordinates
  about the face's axis. Shared fixtures make both produce identical results,
  which guards against a "consistent but wrong" convention.
- **Colour scanning.** The backend crops the middle of each of the nine cells,
  ignores the darkest and brightest pixels (borders and glare), and reports
  the median colour in CIE Lab, a colour space designed to match human
  perception. The browser then compares each sticker with the six *centres
  you scanned* (session calibration) using the CIEDE2000 colour difference,
  so your lighting and your cube's exact shades are taken into account.
- **Animation.** For each turn the nine cubies of that layer rotate around the
  face's axis. At the end they snap back to exact positions and the sticker
  colours are permuted exactly as the logical model says, so the 3D view
  can't drift away from the real state.

More: [docs/architecture.md](docs/architecture.md) (decisions, API contract,
limitations).

## Troubleshooting (Fedora)

| Problem | Fix |
|---|---|
| **"Backend offline"** in the header | Start the backend (Terminal 1) and check it prints `Uvicorn running on http://127.0.0.1:8000`. |
| **Port already in use** | Find the process with `ss -ltnp \| grep -E ':8000\|:5173'` and stop it, or run uvicorn with `--port 8001` and change the proxy target in `frontend/vite.config.ts`. |
| **Camera permission denied** | Click the camera icon in the address bar (Firefox) or the site-info icon (Chromium) and allow the camera for `localhost`, then press Start camera again. |
| **Camera busy / "failed to start"** | Close other apps using the webcam (video calls, OBS, another browser tab). `fuser /dev/video0` shows which process holds it. |
| **No camera found** | Check `ls /dev/video*`. If you use Firefox from Flatpak, make sure it has device access (for example in Flatseal). |
| **Camera blocked on another device / LAN IP** | Browsers only allow cameras on `https://` or `localhost`. Use `localhost` on the laptop itself; LAN or phone use needs HTTPS (not set up by default). |
| **`kociemba` fails to build** | Install the compiler and Python headers: `sudo dnf install gcc python3-devel`. |
| **Wrong Python version** | Any Python 3.12+ works. If needed, install another version per user with `uv python install 3.12` and create the venv with it. Don't replace the system Python. |
| **3D view missing** | WebGL is off or unsupported. Enable hardware acceleration in the browser; the 2D net fallback still works. |
| **Colours misread** | Use softer, more even light; fill the guide; fix ringed stickers by hand. Red/orange under warm bulbs is the most common problem. |

## Privacy

Camera frames stay on your machine. Only the cropped face you explicitly
capture is sent to your local backend, processed in memory and never stored.
There is no analytics.

## Licenses and credits

| Package | License |
|---|---|
| [kociemba](https://github.com/muodov/kociemba) (two-phase solver by Herbert Kociemba, Python/C port by muodov) | **GPL-2.0**. Check obligations before distributing CubePilot. |
| [FastAPI](https://fastapi.tiangolo.com), [Pydantic](https://docs.pydantic.dev) | MIT |
| [Uvicorn](https://www.uvicorn.org), [NumPy](https://numpy.org) | BSD-3-Clause |
| [OpenCV (opencv-python-headless)](https://github.com/opencv/opencv-python), python-multipart | Apache-2.0 |
| [React](https://react.dev), [three.js](https://threejs.org), [Tailwind CSS](https://tailwindcss.com), [Vite](https://vite.dev) | MIT |

CIEDE2000 follows Sharma, Wu & Dalal (2005). Its test values are used in the
unit tests.
