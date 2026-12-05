"""Cubie-level cube model using Kociemba's published conventions.

This model is deliberately independent of the frontend's geometric model
(which derives moves from 3D coordinates). The two are cross-checked by
shared fixtures, and this one is checked against the external `kociemba`
solver by replaying its solutions.

Facelet order is URFDLB, nine stickers per face, row-major (see
docs/cube-conventions.md).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

FACES = "URFDLB"
SOLVED = "".join(f * 9 for f in FACES)
CENTER_INDICES = (4, 13, 22, 31, 40, 49)

# Corner positions: URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB
CORNER_FACELETS = (
    (8, 9, 20), (6, 18, 38), (0, 36, 47), (2, 45, 11),
    (29, 26, 15), (27, 44, 24), (33, 53, 42), (35, 17, 51),
)
CORNER_COLORS = ("URF", "UFL", "ULB", "UBR", "DFR", "DLF", "DBL", "DRB")

# Edge positions: UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR
EDGE_FACELETS = (
    (5, 10), (7, 19), (3, 37), (1, 46), (32, 16), (28, 25),
    (30, 43), (34, 52), (23, 12), (21, 41), (50, 39), (48, 14),
)
EDGE_COLORS = ("UR", "UF", "UL", "UB", "DR", "DF", "DL", "DB", "FR", "FL", "BL", "BR")


@dataclass(frozen=True)
class CubieCube:
    cp: tuple[int, ...]
    co: tuple[int, ...]
    ep: tuple[int, ...]
    eo: tuple[int, ...]

    def multiply(self, b: "CubieCube") -> "CubieCube":
        """Apply b after self (Kociemba's convention: state * move)."""
        return CubieCube(
            cp=tuple(self.cp[b.cp[i]] for i in range(8)),
            co=tuple((self.co[b.cp[i]] + b.co[i]) % 3 for i in range(8)),
            ep=tuple(self.ep[b.ep[i]] for i in range(12)),
            eo=tuple((self.eo[b.ep[i]] + b.eo[i]) % 2 for i in range(12)),
        )


IDENTITY = CubieCube(tuple(range(8)), (0,) * 8, tuple(range(12)), (0,) * 12)

# Basic clockwise quarter turns (Kociemba's cubie tables).
BASIC_MOVES = {
    "U": CubieCube((3, 0, 1, 2, 4, 5, 6, 7), (0,) * 8,
                   (3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11), (0,) * 12),
    "R": CubieCube((4, 1, 2, 0, 7, 5, 6, 3), (2, 0, 0, 1, 1, 0, 0, 2),
                   (8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0), (0,) * 12),
    "F": CubieCube((1, 5, 2, 3, 0, 4, 6, 7), (1, 2, 0, 0, 2, 1, 0, 0),
                   (0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11),
                   (0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0)),
    "D": CubieCube((0, 1, 2, 3, 5, 6, 7, 4), (0,) * 8,
                   (0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11), (0,) * 12),
    "L": CubieCube((0, 2, 6, 3, 4, 1, 5, 7), (0, 1, 2, 0, 0, 2, 1, 0),
                   (0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11), (0,) * 12),
    "B": CubieCube((0, 1, 3, 7, 4, 5, 2, 6), (0, 0, 1, 2, 0, 0, 2, 1),
                   (0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7),
                   (0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1)),
}

MOVE_RE = re.compile(r"^[URFDLB]['2]?$")


def parse_moves(text: str) -> list[str]:
    """Split a move string into validated tokens. Raises ValueError on bad tokens."""
    tokens = text.split()
    for t in tokens:
        if not MOVE_RE.match(t):
            raise ValueError(f"invalid move token: {t!r}")
    return tokens


def apply_moves(cube: CubieCube, moves: list[str]) -> CubieCube:
    for m in moves:
        if not MOVE_RE.match(m):
            raise ValueError(f"invalid move token: {m!r}")
        turns = {"": 1, "2": 2, "'": 3}[m[1:]]
        for _ in range(turns):
            cube = cube.multiply(BASIC_MOVES[m[0]])
    return cube


def to_facelets(cube: CubieCube) -> str:
    f = list(SOLVED)
    for i in range(8):
        j, ori = cube.cp[i], cube.co[i]
        for n in range(3):
            f[CORNER_FACELETS[i][(n + ori) % 3]] = CORNER_COLORS[j][n]
    for i in range(12):
        j, ori = cube.ep[i], cube.eo[i]
        for n in range(2):
            f[EDGE_FACELETS[i][(n + ori) % 2]] = EDGE_COLORS[j][n]
    return "".join(f)


def facelets_after(moves: str, start: str = SOLVED) -> str:
    """Convenience: facelet string after applying moves to a (valid) start state."""
    from .validation import to_cubie  # local import avoids a cycle

    cube = to_cubie(start)
    return to_facelets(apply_moves(cube, parse_moves(moves)))
