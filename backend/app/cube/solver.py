"""Validate, solve with Kociemba's two-phase algorithm, and verify the result."""

from __future__ import annotations

import logging
from dataclasses import dataclass

import kociemba

from .model import SOLVED, apply_moves, parse_moves, to_facelets
from .validation import CubeStateError, to_cubie, validate

log = logging.getLogger(__name__)
ALGORITHM = "Kociemba two-phase"


class SolverError(Exception):
    pass


@dataclass(frozen=True)
class Solution:
    moves: list[str]
    already_solved: bool


def solve(state: str) -> Solution:
    issues = validate(state)
    if issues:
        raise CubeStateError(issues)
    if state == SOLVED:
        # kociemba returns a non-empty sequence for the solved cube, so short-circuit.
        return Solution([], True)
    try:
        moves = parse_moves(kociemba.solve(state))
    except Exception as e:  # library raises bare ValueError/Exception
        log.exception("kociemba failed for a state that passed validation")
        raise SolverError("The solver could not solve this state.") from e
    # Never trust a non-empty string: replay it on our own model.
    if to_facelets(apply_moves(to_cubie(state), moves)) != SOLVED:
        log.error("kociemba solution did not verify: %s", moves)
        raise SolverError("The solver returned a sequence that does not solve the cube.")
    return Solution(moves, False)
