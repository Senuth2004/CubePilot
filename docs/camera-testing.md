# Physical webcam testing checklist

Automated tests cover the scanner with synthetic images and injected frames.
A real webcam and a real cube can only be tested by you. Tick items as you go
and note problems (lighting, which colours were confused, and so on) at the
bottom.

**Status: NOT YET RUN on real hardware.** The camera pipeline was exercised in
headless Firefox using its built-in *fake* camera (getUserMedia → overlay →
crop → `/api/scan-face` → review grid → Stop releases the camera). That proves
the plumbing, not the colour reading on a real cube.

## Setup

1. Start the backend and frontend (see README), then open
   <http://localhost:5173>. Use `localhost`, not your LAN IP: browsers only
   allow cameras on secure origins.
2. Use soft, even light (daylight from a window or a ceiling light). Avoid a
   lamp shining straight at the cube.

## How to hold the cube

Pick a Front face and an Up face (for example green front, white top) and
select them in **Begin scanning**.

| Step | Pointing at camera | On top | On the right | How to get there |
|---|---|---|---|---|
| 1 | F | U | R | Starting grip |
| 2 | R | U | B | Turn whole cube a quarter turn to the left (about the vertical axis) |
| 3 | B | U | L | Another quarter turn left |
| 4 | L | U | F | Another quarter turn left |
| 5 | U | B | R | Back to starting grip, then tip the top towards the camera |
| 6 | D | F | R | Back to starting grip, then tip the bottom towards the camera |

Never turn a single layer while scanning.

## Checklist

### Basic flow
- [ ] Clicking **Start camera** shows the browser permission prompt (no prompt before that click).
- [ ] The video is not mirrored: move the cube right and the image moves right.
- [ ] The 3×3 guide stays aligned with the video when you resize the window.
- [ ] The live preview swatches follow the stickers inside the guide.
- [ ] Scan a **solved** cube, all six faces → net shows six uniform faces → Solve says "already solved".
- [ ] Scan a **scrambled** cube (all six faces) → review net → tick the checkbox → Solve.
- [ ] The 3D preview matches your physical cube (Front towards you, Up on top) **before** playing.
- [ ] Follow every move physically → the cube is solved and the app says "Solved!".
- [ ] After the sixth face the camera turns off (webcam LED off).

### Guidance
- [ ] Auto capture: holding a face still for ~1 s captures it; it doesn't re-capture the same face, and captures the next face after you turn the cube.
- [ ] Auto capture doesn't fire while the cube is moving or when no cube is in the square.
- [ ] The setup screen lists the predicted Right/Back/Left/Down colours, and they match your cube.
- [ ] Each step says "Step N of 6" and how to turn the cube to get there, in colours.
- [ ] Pointing the wrong face at the camera (e.g. F again during the R step) shows a "looks …" warning.

### Corrections
- [ ] Capture one face deliberately rotated, fix it with ⟲/⟳ before accepting → still solves.
- [ ] Accept a face rotated *without* fixing it → Solve reports an impossible cube (not a wrong solution).
- [ ] Fix a sticker by painting it in the net, then rescan another face → your fix survives.
- [ ] Rescan one face (click its tab) → other faces are kept.
- [ ] Try to give two faces the same centre colour → blocked with a message.
- [ ] If counts are off after six faces, "Suggest a fix: 9 of each colour" rings the changed stickers; check them against the cube.

### Lighting and colours
- [ ] Daylight
- [ ] Room/ceiling light (warm)
- [ ] Shadow across part of the face
- [ ] Glare spot → glare warning appears
- [ ] Dim light → "too dark" warning
- [ ] Red vs orange separated correctly (note any ringed "uncertain" stickers)
- [ ] White vs yellow separated correctly
- [ ] Stickerless cube (if available)
- [ ] Stickered cube (if available)

### Camera lifecycle and errors
- [ ] Deny permission → clear message; Manual tab still works.
- [ ] Re-allow in browser site settings → Start camera works.
- [ ] Webcam busy (open it in another app first) → "busy" message.
- [ ] **Stop camera** → LED turns off.
- [ ] Switch to the Manual tab while the camera is on → LED turns off.
- [ ] Stop and restart several times → no errors, LED behaves.
- [ ] Camera picker appears if you have more than one camera; switching works.

## Notes / results

| Date | Browser | Lighting | Result | Problems |
|---|---|---|---|---|
| | | | | |
