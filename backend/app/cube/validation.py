"""Physical-solvability validation of a 54-character URFDLB facelet string.

Checks run in order and stop at the first failing stage, because later
checks are meaningless once an earlier one fails.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from .model import (
    CENTER_INDICES, CORNER_COLORS, CORNER_FACELETS, EDGE_COLORS, EDGE_FACELETS,
    FACES, CubieCube,
)


@dataclass(frozen=True)
class Issue:
    code: str
    message: str


class CubeStateError(Exception):
    def __init__(self, issues: list[Issue]):
        super().__init__("; ".join(i.message for i in issues))
        self.issues = issues


def _parity(perm: tuple[int, ...]) -> int:
    inversions = sum(
        1 for i in range(len(perm)) for j in range(i + 1, len(perm)) if perm[i] > perm[j]
    )
    return inversions % 2


def _format_checks(state: str) -> list[Issue]:
    if len(state) != 54:
        return [Issue("INVALID_LENGTH", f"State must have 54 stickers, got {len(state)}.")]
    bad = sorted({c for c in state if c not in FACES})
    if bad:
        return [Issue("INVALID_CHARACTERS",
                      f"Only the letters U, R, F, D, L, B are allowed (found {', '.join(map(repr, bad))}).")]
    counts = Counter(state)
    wrong = [f"{f}={counts[f]}" for f in FACES if counts[f] != 9]
    if wrong:
        return [Issue("COLOR_COUNT",
                      "Each colour must appear exactly 9 times; counts are off: " + ", ".join(wrong) + ".")]
    centers = [state[i] for i in CENTER_INDICES]
    if centers != list(FACES):
        return [Issue("CENTER_MISMATCH",
                      "Centre stickers must be U, R, F, D, L, B in order (got " + "".join(centers) + ").")]
    return []


def to_cubie(state: str) -> CubieCube:
    """Convert facelets to cubies, raising CubeStateError on any impossibility
    detectable at this level (format, bad/duplicate pieces). Orientation and
    parity are checked separately by `validate`."""
    issues = _format_checks(state)
    if issues:
        raise CubeStateError(issues)

    cp, co, problems = [], [], []
    for i, facelets in enumerate(CORNER_FACELETS):
        colors = [state[k] for k in facelets]
        ori = next((o for o in range(3) if colors[o] in "UD"), None)
        if ori is None:
            problems.append(f"corner at {CORNER_COLORS[i]} has no U/D sticker ({''.join(colors)})")
            cp.append(-1); co.append(0)
            continue
        c1, c2 = colors[(ori + 1) % 3], colors[(ori + 2) % 3]
        j = next((j for j, cc in enumerate(CORNER_COLORS) if cc[1] == c1 and cc[2] == c2), None)
        if j is None:
            problems.append(f"corner at {CORNER_COLORS[i]} has an impossible colour combination ({''.join(colors)})")
            cp.append(-1); co.append(0)
            continue
        cp.append(j); co.append(ori)

    ep, eo = [], []
    for i, (a, b) in enumerate(EDGE_FACELETS):
        x, y = state[a], state[b]
        for j, ec in enumerate(EDGE_COLORS):
            if (x, y) == (ec[0], ec[1]):
                ep.append(j); eo.append(0); break
            if (x, y) == (ec[1], ec[0]):
                ep.append(j); eo.append(1); break
        else:
            problems.append(f"edge at {EDGE_COLORS[i]} has an impossible colour combination ({x}{y})")
            ep.append(-1); eo.append(0)

    for name, perm, labels in (("corner", cp, CORNER_COLORS), ("edge", ep, EDGE_COLORS)):
        counts = Counter(p for p in perm if p >= 0)
        dup = [labels[p] for p, n in counts.items() if n > 1]
        missing = [labels[p] for p in range(len(labels)) if counts[p] == 0]
        if dup:
            problems.append(f"duplicated {name} piece(s): {', '.join(dup)}")
        if missing and not dup and all(p >= 0 for p in perm):
            problems.append(f"missing {name} piece(s): {', '.join(missing)}")

    if problems:
        raise CubeStateError([Issue(
            "INVALID_CUBIES",
            "Some pieces cannot exist on a real cube — check these stickers: " + "; ".join(problems) + ".",
        )])
    return CubieCube(tuple(cp), tuple(co), tuple(ep), tuple(eo))


def validate(state: str) -> list[Issue]:
    """Return an empty list for a physically solvable state, else the issues."""
    try:
        cube = to_cubie(state)
    except CubeStateError as e:
        return e.issues
    if sum(cube.eo) % 2:
        return [Issue("EDGE_FLIP",
                      "One edge piece is flipped in place. This cannot happen by turning; "
                      "re-check the two-colour edge stickers (or the cube was reassembled).")]
    if sum(cube.co) % 3:
        return [Issue("CORNER_TWIST",
                      "A corner piece is twisted in place. Re-check the three-colour corner stickers.")]
    if _parity(cube.cp) != _parity(cube.ep):
        return [Issue("PARITY_MISMATCH",
                      "Two pieces appear swapped, which is impossible by turning. "
                      "Re-check the stickers (a face may have been scanned rotated).")]
    return []
