# Architecture and decisions

## Data flow

```
 Manual net editor ─┐
                    ├─► colour labels (54) ──► centre mapping ──► facelet string (URFDLB)
 Camera scanner ────┘         ▲                                          │
   │ capture (JPEG crop)      │ session calibration                      ▼
   ▼                          │ (CIEDE2000 vs scanned centres)     POST /api/solve
 POST /api/scan-face ─► Lab measurements ─┘                    validate → kociemba → verify
                                                                         │
                     3D viewer / 2D net ◄── playback cursor ◄── move list
```

1. **Input** produces 54 *colour labels* (white, red, …) or `null` for unknown.
   Camera measurements are only suggestions until the user accepts each face
   and confirms the review checkbox.
2. **Centre mapping** (`src/cube/colors.ts` `toFacelets`) turns colour labels
   into face letters using the six centres. Display colour data never leaves
   the frontend; the backend only sees face letters.
3. **Backend** validates physical solvability, solves with Kociemba's
   two-phase algorithm, then *replays the solution on its own model* and only
   returns it if the cube ends up solved.
4. **Playback** precomputes `states[0..N]` from the immutable move list. The
   cursor only advances when a turn animation reports completion. The 3D view
   commits a turn by permuting its colours with the same permutation as the
   logical model, then snaps every cubie back to its exact integer home, so
   it can't drift.

## Repository layout

```
backend/app/cube/     model.py (cubie model, moves), validation.py, solver.py
backend/app/vision/   scan.py (decode, ROI sampling, Lab, warnings)
backend/app/main.py   thin FastAPI routes + error contract
frontend/src/cube/    model.ts (geometric model, permutations), colors.ts
frontend/src/features editor.ts (reducer + calibration), classify.ts (CIEDE2000),
                      scan.ts (orientation table, grid rotation, guide rect),
                      camera.ts (getUserMedia lifecycle, capture), player.ts,
                      cube3d.ts (three.js engine), theme.ts
frontend/src/components  CubeNet, ColorPalette, CameraScanner, CubeViewer, SolutionPlayer
fixtures/scrambles.json  shared cross-check fixtures (see cube-conventions.md)
```

## API contract

All errors use `{"error": {"code": str, "message": str, "issues": [{code, message}]}}`.

| Route | Success | Errors |
|---|---|---|
| `GET /api/health` | `{"status":"ok","solver":"Kociemba two-phase"}` | – |
| `POST /api/validate` `{"state"}` | **200** `{"valid": bool, "issues": [...]}`. An invalid *cube* is still a 200 with `valid:false`. | 422 `MALFORMED_REQUEST` (bad JSON/schema) |
| `POST /api/solve` `{"state"}` | 200 `{"moves","moveCount","alreadySolved","algorithm","metric"}` | 422 with the cube error code; 422 `MALFORMED_REQUEST`; 500 `SOLVER_FAILED` / `INTERNAL_ERROR` |
| `POST /api/scan-face` multipart `image`, optional `sample` | 200 scan result (below) | 413 `IMAGE_TOO_LARGE`; 422 `INVALID_IMAGE`, `IMAGE_DIMENSIONS`, `INVALID_PARAMETER`, `MALFORMED_REQUEST` |

Cube error codes, checked in this order (the first failing stage is reported):
`INVALID_LENGTH`, `INVALID_CHARACTERS`, `COLOR_COUNT`, `CENTER_MISMATCH`,
`INVALID_CUBIES` (impossible/duplicate/missing pieces), `EDGE_FLIP` (edge
orientation sum odd), `CORNER_TWIST` (corner orientation sum not ≡ 0 mod 3),
`PARITY_MISMATCH` (corner and edge permutation parities differ).

A solved state returns `moves: []`, `alreadySolved: true` *without* calling
kociemba (kociemba returns a non-empty sequence for the solved cube).

### Scan contract (version 1)

- Input: JPEG, PNG or WebP (checked by magic bytes), ≤ 2 MiB, decoded size
  60–1024 px per side. The frontend sends a 300×300 JPEG crop of the guide
  square. Larger images are refused *inside the decoder*
  (`OPENCV_IO_MAX_IMAGE_PIXELS`), so a small file can't expand into a huge
  bitmap.
- `sample` (0.2–0.8, default 0.5): fraction of each cell's width/height that
  is measured, centred. This avoids black borders and rounded sticker corners.
- Per cell: drop the darkest 10% (shadow/border) and brightest 15% (glare) of
  pixels by lightness, then take the median.
- Response: `{version, width, height, cells[9], warnings[]}`, with cells in
  row-major order as seen by the camera.
  - `rgb`: sRGB 0–255 (converted from OpenCV's BGR order).
  - `lab`: CIE L\*a\*b\*, D65. `L` 0–100, `a`/`b` roughly −128..127 (OpenCV
    float conversion of 0–1 BGR input).
  - `quality`: `1 − (Lab std-dev of kept pixels)/25`, clipped to 0–1. It
    measures how uniform the patch is. It is **not** a probability.
- Warnings (heuristics): `NOT_SQUARE`, `TOO_DARK` (median L < 25), `GLARE`
  (10–90% of a cell's pixels saturated), `UNEVEN_CELLS` (quality < 0.5),
  `LOW_DETAIL` (Laplacian variance < 15: blur or no sticker borders).
- Images are processed in memory and never written to disk or logged.

## Colour classification (frontend)

- **Centre prediction.** From the chosen Front/Up colours the app rotates the
  standard colour scheme (white–yellow, green–blue, red–orange opposite) to
  predict every centre (`predictScheme` in `src/cube/colors.ts`). Step
  instructions name the colours, and the centre for each capture is
  pre-selected from the prediction instead of guessed from generic values.
  It's only a prediction: users with another scheme can still pick each
  centre colour themselves.
- **Wrong-face check.** Each captured middle sticker is matched against the
  centres already scanned (plus nominal values). If it doesn't look like the
  expected colour, the capture shows a warning such as "looks green, like the
  F face you already scanned". The warning is advisory and never blocks.
- **Distance.** CIEDE2000 with lightness weighted half (`kL = 2`), because
  webcam auto-exposure changes brightness between captures far more than hue.
- **Calibration.** First pass: compare with this session's scanned centres
  (unscanned colours use nominal values; the UI says it's a rough guess).
  Once all six faces are in, four refinement rounds set each colour's
  reference to the median of *all* stickers currently labelled that colour,
  including the user's corrections. A misleading centre (logo, glare) is
  outvoted by its eight siblings. Every manual edit re-runs this, so fixing
  one sticker can correct similar ones. Manual edits are never changed.
- **Confidence** = `min(1, 1.5·margin) · (0.5 + 0.5·closeness)`, with
  `margin = (d2−d1)/(d2+d1)` and `closeness = max(0, 1 − d1/30)`. Below 0.35
  a sticker is ringed as uncertain. This is a heuristic, not a probability.
- **"9 of each" fix (opt-in).** If counts are off after a full scan, a
  button offers a reassignment of the automatically read stickers so that
  each colour appears 9 times. It uses greedy assignment by regret, keeps
  centres and manual edits, rings every changed sticker and clears the review
  checkbox. It's never applied automatically.

## Decisions and trade-offs

| Decision | Why |
|---|---|
| **Python 3.14** (system) instead of 3.12 | 3.12 isn't installed. All pinned deps install and pass tests on 3.14 (kociemba builds its C extension; OpenCV ships cp314 wheels). If something breaks later, `uv python install 3.12` is a user-level fallback. |
| **OpenCV 4.14** instead of 5.x | OpenCV 5.x ships macOS wheels only for macOS 15+. 4.14 has wheels for Windows, Linux and macOS 13+ (arm64) / 14+ (x86_64) and passes the same tests. |
| **`start.py`** one-command starter | Plain Python (no shell features), so the same script runs on Windows, macOS and Linux. `start.sh`/`start.bat` are thin wrappers. It starts uvicorn and Vite directly (not via npm/npx) so Ctrl+C leaves no orphan processes. Only Linux has been run; Windows/macOS were checked by package/wheel availability. |
| **Raw three.js** instead of React Three Fiber | The turn animation is imperative (re-parent, animate, snap, permute). R3F would add a dependency and wouldn't make that simpler. |
| Render on demand | No continuous render loop. Frames are drawn only on orbit, resize or during a turn, which is cheap on Iris Xe. DPR is capped at 1.5, with no shadows or post-processing. |
| Own validation instead of relying on kociemba | kociemba only says "Probably cubestring is invalid". We need specific, actionable error codes. |
| Server-side solution verification | Never trust a non-empty solver string. |
| Live preview computed in the browser | 4 Hz average of nine 5×5 patches on a 30×30 canvas. Nothing is sent to the backend until the explicit Capture. |
| Video not mirrored in scan mode | Avoids a whole class of left/right mistakes. The overlay is an SVG whose `viewBox` is the video's intrinsic size, so it letterboxes exactly like the `object-fit: contain` video. The crop uses the same `guideRect()` numbers. |
| Pause policy | Pause lets the current turn finish, then stops. Jumping (move list, Restart, End) cancels a running turn without committing it. |
| Reduced motion | `prefers-reduced-motion` → turns are applied instantly; CSS transitions are disabled. |
| No WebGL | The same player drives a 2D net (turn timing kept). |
| Camera facing | `facingMode: ideal 'environment'` (rear camera on phones), device picker when more than one camera is present. |
| Bundle | ~230 KB gzipped (mostly three.js). Acceptable for a local app; not code-split. |

## Known limitations

- Scanning uses a fixed guide. There is no automatic cube detection or
  perspective correction; the user must fill the square.
- Confidence is a heuristic. Very warm or very dim light can still swap
  red/orange; the review step exists for this reason.
- `kociemba` is GPL-2.0. Fine for personal/local use; check obligations
  before distributing.
