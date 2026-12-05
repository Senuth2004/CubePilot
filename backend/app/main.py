"""CubePilot HTTP API. Route handlers stay thin; logic lives in app.cube / app.vision.

Plain `def` routes run in FastAPI's threadpool, so CPU-bound solving and
image processing do not block the event loop.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .cube.solver import ALGORITHM, SolverError, solve
from .cube.validation import CubeStateError, validate
from .schemas import (
    ErrorResponse, IssueOut, ScanResponse, SolveResponse, StateRequest, ValidateResponse,
)
from .vision.scan import MAX_BYTES, ScanError, scan_face

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("cubepilot")

app = FastAPI(title="CubePilot API", version="1.0.0")


def error(status: int, code: str, message: str, issues=()) -> JSONResponse:
    body = {"error": {"code": code, "message": message,
                      "issues": [{"code": i.code, "message": i.message} for i in issues]}}
    return JSONResponse(status_code=status, content=body)


@app.exception_handler(RequestValidationError)
def malformed(_request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    where = ".".join(str(p) for p in first.get("loc", ()))
    return error(422, "MALFORMED_REQUEST", f"Malformed request ({where}: {first.get('msg', 'invalid')}).")


@app.exception_handler(Exception)
def unexpected(_request, exc: Exception):
    log.exception("Unhandled error", exc_info=exc)
    return error(500, "INTERNAL_ERROR", "Unexpected server error. See the backend log for details.")


@app.get("/api/health")
def health():
    return {"status": "ok", "solver": ALGORITHM}


@app.post("/api/validate", response_model=ValidateResponse)
def validate_state(req: StateRequest):
    issues = validate(req.state)
    return ValidateResponse(valid=not issues, issues=[IssueOut(code=i.code, message=i.message) for i in issues])


@app.post("/api/solve", response_model=SolveResponse,
          responses={422: {"model": ErrorResponse}, 500: {"model": ErrorResponse}})
def solve_state(req: StateRequest):
    try:
        result = solve(req.state)
    except CubeStateError as e:
        return error(422, e.issues[0].code, e.issues[0].message, e.issues)
    except SolverError as e:
        return error(500, "SOLVER_FAILED", str(e))
    return SolveResponse(moves=result.moves, moveCount=len(result.moves),
                         alreadySolved=result.already_solved, algorithm=ALGORITHM)


@app.post("/api/scan-face", response_model=ScanResponse,
          responses={413: {"model": ErrorResponse}, 422: {"model": ErrorResponse}})
def scan(image: UploadFile = File(...), sample: float = Form(0.5)):
    data = image.file.read(MAX_BYTES + 1)  # bounded read; never stored on disk by us
    try:
        return scan_face(data, sample)
    except ScanError as e:
        return error(e.status, e.code, e.message)
