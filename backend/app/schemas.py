from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class StateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # Length/alphabet are checked by our validator so the user gets a cube-specific
    # error code instead of a generic schema error; this bound only stops abuse.
    state: str = Field(max_length=200)


class IssueOut(BaseModel):
    code: str
    message: str


class ValidateResponse(BaseModel):
    valid: bool
    issues: list[IssueOut]


class SolveResponse(BaseModel):
    moves: list[str]
    moveCount: int
    alreadySolved: bool
    algorithm: str
    metric: str = "HTM (face-turn metric: R, R' and R2 each count as one move)"


class ErrorBody(BaseModel):
    code: str
    message: str
    issues: list[IssueOut] = []


class ErrorResponse(BaseModel):
    error: ErrorBody


class ScanCell(BaseModel):
    index: int
    rgb: list[int]
    lab: list[float]
    quality: float


class ScanWarning(BaseModel):
    code: str
    message: str


class ScanResponse(BaseModel):
    version: int
    width: int
    height: int
    cells: list[ScanCell]
    warnings: list[ScanWarning]
