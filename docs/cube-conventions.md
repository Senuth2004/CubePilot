# Cube conventions

Everything in CubePilot (backend validation, frontend model, 3D view, camera
scanning) uses the conventions on this page. If you change one, all tests that
use `fixtures/scrambles.json` should fail, which is intentional.

## Facelet string

A cube state is a 54-character string in **URFDLB** order (Kociemba's order),
nine stickers per face, read row by row (row-major).

| Face | Name  | Indices | Centre index |
|------|-------|---------|--------------|
| U    | Up    | 0–8     | 4            |
| R    | Right | 9–17    | 13           |
| F    | Front | 18–26   | 22           |
| D    | Down  | 27–35   | 31           |
| L    | Left  | 36–44   | 40           |
| B    | Back  | 45–53   | 49           |

Solved: `UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB`

**Letters are centre identities, not colours.** `R` means "the same colour as
the Right centre", whatever that colour is on your cube. Colour names are only
used in the UI and are converted with the six centres (`src/cube/colors.ts`
`toFacelets`).

## Net (each face drawn as seen looking straight at it)

```
             +----------+
             | U0 U1 U2 |      U is seen from above, with B at its top edge
             | U3 U4 U5 |
             | U6 U7 U8 |
  +----------+----------+----------+----------+
  | L0 L1 L2 | F0 F1 F2 | R0 R1 R2 | B0 B1 B2 |
  | L3 L4 L5 | F3 F4 F5 | R3 R4 R5 | B3 B4 B5 |
  | L6 L7 L8 | F6 F7 F8 | R6 R7 R8 | B6 B7 B8 |
  +----------+----------+----------+----------+
             | D0 D1 D2 |      D is seen from below, with F at its top edge
             | D3 D4 D5 |
             | D6 D7 D8 |
             +----------+
```

(`R0` is facelet index 9, `F0` is 18, and so on.)

## 3D axes

Right-handed: **+X = right, +Y = up, +Z = towards the viewer (front)**.

| Face | Outward normal | Local top | Local right |
|------|----------------|-----------|-------------|
| U    | +Y             | −Z (B)    | +X (R)      |
| R    | +X             | +Y (U)    | −Z (B)      |
| F    | +Z             | +Y (U)    | +X (R)      |
| D    | −Y             | +Z (F)    | +X (R)      |
| L    | −X             | +Y (U)    | +Z (F)      |
| B    | −Z             | +Y (U)    | −X (L)      |

Sticker at row `r`, column `c` (0-based) of a face sits on the cubie at
`normal + (1−r)·top + (c−1)·right`, facing `normal`. All coordinates are the
integers −1, 0, 1.

## Moves

Standard Singmaster notation for the 18 face turns: `U R F D L B`, each with
`'` (prime) and `2`.

- `X` = **clockwise quarter turn as seen looking at face X from outside**,
  which is a −90° rotation about X's outward normal (right-hand rule).
- `X'` = counter-clockwise (+90°). `X2` = half turn (180°).
- Move counts use the **face-turn metric**: `R`, `R'` and `R2` each count as 1.

Reference results of one clockwise turn from solved (used in tests on both
sides):

```
U: UUUUUUUUUBBBRRRRRRRRRFFFFFFDDDDDDDDDFFFLLLLLLLLLBBBBBB
R: UUFUUFUUFRRRRRRRRRFFDFFDFFDDDBDDBDDBLLLLLLLLLUBBUBBUBB
F: UUUUUULLLURRURRURRFFFFFFFFFRRRDDDDDDLLDLLDLLDBBBBBBBBB
D: UUUUUUUUURRRRRRFFFFFFFFFLLLDDDDDDDDDLLLLLLBBBBBBBBBRRR
L: BUUBUUBUURRRRRRRRRUFFUFFUFFFDDFDDFDDLLLLLLLLLBBDBBDBBD
B: RRRUUUUUURRDRRDRRDFFFFFFFFFDDDDDDLLLULLULLULLBBBBBBBBB
```

Sticker-level check (catches transposed/mirrored faces that face letters
can't): after `U`, sticker 0 (U back-left) is at index 2 (U back-right) and
sticker 18 (F top-left) is at 36 (L top-left). After `R`, sticker 20 → 2,
2 → 51, 9 → 11.

## How the two models check each other

| | Backend (`backend/app/cube/model.py`) | Frontend (`frontend/src/cube/model.ts`) |
|---|---|---|
| Method | Kociemba's published cubie tables (corner/edge permutation + orientation) | Derived from the 3D axis table above by rotating integer sticker positions |
| External check | `kociemba.solve(turn(X)) == X'` for all 6 faces; kociemba README example | Same README example; reproduces backend fixtures exactly |

`fixtures/scrambles.json` is produced by the backend model and solved with
kociemba. The frontend must reproduce every state from the scramble and solve
it with the stored kociemba solution. Two independent implementations plus an
external solver agreeing is strong evidence that the convention is right.

## Camera scan orientation

The camera can't tell which way the whole cube is facing, so the user holds it
in a fixed way. With this grip, the camera image read left-to-right,
top-to-bottom **is exactly the facelet order of that face**. No remapping is
needed:

| Scan face | Centre at top of image | Centre at right of image |
|-----------|------------------------|--------------------------|
| F         | U                      | R                        |
| R         | U                      | B                        |
| B         | U                      | L                        |
| L         | U                      | F                        |
| U         | B                      | R                        |
| D         | F                      | R                        |

Practical grip: Front facing you, Up on top. For R, B and L, turn the whole
cube about the vertical axis. For U, tip the top towards you (Back is now at
the top of the image). For D, tip the bottom towards you (Front at the top).

The video preview is **not mirrored**, so what you see is what gets sampled.
