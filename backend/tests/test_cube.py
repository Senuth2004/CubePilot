import json
import random
from pathlib import Path

import kociemba
import pytest

from app.cube.model import (
    IDENTITY, SOLVED, apply_moves, facelets_after, parse_moves, to_facelets,
)
from app.cube.solver import solve
from app.cube.validation import CubeStateError, to_cubie, validate

# Hand-derived single-turn results (see docs/cube-conventions.md). These are
# the widely published Kociemba facelet strings for one clockwise turn.
KNOWN_TURNS = {
    "U": "UUUUUUUUU" "BBBRRRRRR" "RRRFFFFFF" "DDDDDDDDD" "FFFLLLLLL" "LLLBBBBBB",
    "R": "UUFUUFUUF" "RRRRRRRRR" "FFDFFDFFD" "DDBDDBDDB" "LLLLLLLLL" "UBBUBBUBB",
    "F": "UUUUUULLL" "URRURRURR" "FFFFFFFFF" "RRRDDDDDD" "LLDLLDLLD" "BBBBBBBBB",
    "D": "UUUUUUUUU" "RRRRRRFFF" "FFFFFFLLL" "DDDDDDDDD" "LLLLLLBBB" "BBBBBBRRR",
    "L": "BUUBUUBUU" "RRRRRRRRR" "UFFUFFUFF" "FDDFDDFDD" "LLLLLLLLL" "BBDBBDBBD",
    "B": "RRRUUUUUU" "RRDRRDRRD" "FFFFFFFFF" "DDDDDDLLL" "ULLULLULL" "BBBBBBBBB",
}

# Published example from the kociemba package README (external reference).
README_STATE = "DRLUUBFBRBLURRLRUBLRDDFDLFUFUFFDBRDUBRUFLLFDDBFLUBLRBD"
README_SOLUTION = "D2 R' D' F2 B D R2 D2 R' F2 D' F2 U' B2 L2 U2 D R2 U"

FIXTURES = json.loads((Path(__file__).parents[2] / "fixtures" / "scrambles.json").read_text())["scrambles"]


def swap(s: str, i: int, j: int) -> str:
    lst = list(s)
    lst[i], lst[j] = lst[j], lst[i]
    return "".join(lst)


@pytest.mark.parametrize("move,expected", KNOWN_TURNS.items())
def test_single_turns_match_reference(move, expected):
    assert facelets_after(move) == expected


@pytest.mark.parametrize("move", list(KNOWN_TURNS))
def test_external_solver_inverts_single_turn(move):
    # kociemba is an independent implementation: it must undo our turn with the inverse.
    assert kociemba.solve(KNOWN_TURNS[move]) == move + "'"


@pytest.mark.parametrize("move", list(KNOWN_TURNS))
def test_move_orders(move):
    assert apply_moves(IDENTITY, [move] * 4) == IDENTITY
    assert apply_moves(IDENTITY, [move + "2"] * 2) == IDENTITY
    assert apply_moves(IDENTITY, [move, move + "'"]) == IDENTITY


def test_readme_solution_replays_to_solved():
    assert validate(README_STATE) == []
    assert to_facelets(apply_moves(to_cubie(README_STATE), parse_moves(README_SOLUTION))) == SOLVED


@pytest.mark.parametrize("fx", FIXTURES, ids=lambda f: f["scramble"])
def test_fixtures_reproduce_and_solve(fx):
    assert facelets_after(fx["scramble"]) == fx["state"]
    result = solve(fx["state"])
    assert not result.already_solved and result.moves
    assert facelets_after(" ".join(result.moves), fx["state"]) == SOLVED
    assert facelets_after(fx["solution"], fx["state"]) == SOLVED  # stored copy used by frontend tests


def test_random_scrambles_solve_seeded():
    rng = random.Random(7)
    for _ in range(20):
        scramble = [rng.choice("URFDLB") + rng.choice(["", "'", "2"]) for _ in range(25)]
        state = facelets_after(" ".join(scramble))
        assert validate(state) == []
        assert facelets_after(" ".join(solve(state).moves), state) == SOLVED


def test_solved_short_circuits():
    r = solve(SOLVED)
    assert r.already_solved and r.moves == []


@pytest.mark.parametrize("state,code", [
    (SOLVED[:53], "INVALID_LENGTH"),
    (SOLVED[:53] + "X", "INVALID_CHARACTERS"),
    ("U" + SOLVED[1:52] + "UU", "COLOR_COUNT"),
    (swap(SOLVED, 4, 13), "CENTER_MISMATCH"),
    (swap(SOLVED, 20, 10), "INVALID_CUBIES"),          # corner gets U,R,R; edge duplicates UF
    (swap(SOLVED, 7, 19), "EDGE_FLIP"),                # UF edge flipped in place
    (SOLVED[:8] + "FU" + SOLVED[10:20] + "R" + SOLVED[21:], "CORNER_TWIST"),  # URF twisted in place
    (swap(SOLVED, 19, 10), "PARITY_MISMATCH"),         # UF and UR edges swapped
])
def test_invalid_states(state, code):
    issues = validate(state)
    assert [i.code for i in issues] == [code]
    with pytest.raises(CubeStateError):
        solve(state)


def test_invalid_on_scrambled_state():
    state = FIXTURES[0]["state"]
    # Flipping a single edge of a scrambled cube must be caught too.
    assert validate(swap(state, 7, 19))[0].code in {"EDGE_FLIP", "INVALID_CUBIES"}


def test_bad_move_tokens_rejected():
    with pytest.raises(ValueError):
        parse_moves("R U X")
    with pytest.raises(ValueError):
        parse_moves("R3")
