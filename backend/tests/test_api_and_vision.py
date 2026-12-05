import json
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.cube.model import SOLVED, facelets_after
from app.main import app
from app.vision.scan import scan_face

client = TestClient(app)
FIXTURES = json.loads((Path(__file__).parents[2] / "fixtures" / "scrambles.json").read_text())["scrambles"]

# Asymmetric 3x3 grid (RGB). Every row and column differs, so a mirrored or
# rotated read-out would fail the order assertions.
GRID = [
    (255, 255, 255), (200, 20, 30), (0, 150, 70),
    (255, 120, 0), (0, 70, 180), (250, 220, 0),
    (0, 150, 70), (255, 255, 255), (200, 20, 30),
]
NAMES = ["white", "red", "green", "orange", "blue", "yellow", "green", "white", "red"]


def face_png(grid=GRID, size=300, scale=1.0, glare=False, fmt=".png") -> bytes:
    img = np.full((size, size, 3), 20, np.uint8)  # black plastic
    cell = size // 3
    pad = cell // 10
    for i, rgb in enumerate(grid):
        r, c = divmod(i, 3)
        color = np.clip(np.array(rgb[::-1], float) * scale, 0, 255).astype(np.uint8)  # to BGR
        img[r * cell + pad:(r + 1) * cell - pad, c * cell + pad:(c + 1) * cell - pad] = color
    if glare:
        cv2.circle(img, (cell // 2 + cell, cell // 2), cell // 4, (255, 255, 255), -1)
    ok, buf = cv2.imencode(fmt, img)
    assert ok
    return buf.tobytes()


def nearest(lab, refs):
    return min(refs, key=lambda k: np.linalg.norm(np.array(lab) - np.array(refs[k])))


# ---------- API: cube ----------

def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_validate_valid_and_invalid():
    assert client.post("/api/validate", json={"state": SOLVED}).json() == {"valid": True, "issues": []}
    r = client.post("/api/validate", json={"state": SOLVED[:50]})
    assert r.status_code == 200
    assert r.json()["valid"] is False and r.json()["issues"][0]["code"] == "INVALID_LENGTH"


def test_solve_solved():
    r = client.post("/api/solve", json={"state": SOLVED})
    assert r.status_code == 200
    body = r.json()
    assert body["moves"] == [] and body["moveCount"] == 0 and body["alreadySolved"] is True
    assert body["algorithm"] == "Kociemba two-phase"


@pytest.mark.parametrize("fx", FIXTURES[:4], ids=lambda f: f["scramble"])
def test_solve_scramble_replays(fx):
    r = client.post("/api/solve", json={"state": fx["state"]})
    assert r.status_code == 200
    body = r.json()
    assert body["moveCount"] == len(body["moves"]) > 0 and body["alreadySolved"] is False
    assert facelets_after(" ".join(body["moves"]), fx["state"]) == SOLVED


def test_solve_invalid_state_is_422_with_code():
    flipped = list(SOLVED)
    flipped[7], flipped[19] = flipped[19], flipped[7]
    r = client.post("/api/solve", json={"state": "".join(flipped)})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "EDGE_FLIP"


@pytest.mark.parametrize("payload", [{}, {"state": 5}, {"state": SOLVED, "extra": 1}, "not json"])
def test_malformed_requests(payload):
    if isinstance(payload, str):
        r = client.post("/api/solve", content=payload, headers={"content-type": "application/json"})
    else:
        r = client.post("/api/solve", json=payload)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "MALFORMED_REQUEST"


# ---------- vision ----------

def test_scan_order_and_colours():
    result = scan_face(face_png())
    assert [c["index"] for c in result["cells"]] == list(range(9))
    for cell, rgb in zip(result["cells"], GRID):
        assert np.abs(np.array(cell["rgb"]) - np.array(rgb)).max() <= 2
        assert cell["quality"] > 0.9
    # Lab scale: white is L~100 with near-zero chroma.
    white = result["cells"][0]["lab"]
    assert white[0] > 95 and abs(white[1]) < 2 and abs(white[2]) < 2
    assert result["warnings"] == []


@pytest.mark.parametrize("scale", [0.6, 0.8, 1.15])
def test_scan_classification_under_brightness_changes(scale):
    cells = scan_face(face_png(scale=scale))["cells"]
    # Session-style calibration: references come from the same capture.
    refs = {}
    for name, cell in zip(NAMES, cells):
        refs.setdefault(name, cell["lab"])
    assert [nearest(c["lab"], refs) for c in cells] == NAMES


def test_scan_jpeg():
    cells = scan_face(face_png(fmt=".jpg"))["cells"]
    for cell, rgb in zip(cells, GRID):
        assert np.abs(np.array(cell["rgb"]) - np.array(rgb)).max() <= 12


def test_glare_and_dark_warnings():
    codes = {w["code"] for w in scan_face(face_png(glare=True))["warnings"]}
    assert "GLARE" in codes
    codes = {w["code"] for w in scan_face(face_png(scale=0.12))["warnings"]}
    assert "TOO_DARK" in codes


def test_scan_endpoint_ok():
    r = client.post("/api/scan-face", files={"image": ("face.png", face_png(), "image/png")})
    assert r.status_code == 200
    body = r.json()
    assert body["version"] == 1 and len(body["cells"]) == 9


def test_scan_rejects_garbage():
    r = client.post("/api/scan-face", files={"image": ("x.png", b"not an image", "image/png")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "INVALID_IMAGE"


def test_scan_rejects_oversized_upload():
    r = client.post("/api/scan-face", files={"image": ("x.png", b"\0" * (2 * 1024 * 1024 + 10), "image/png")})
    assert r.status_code == 413 and r.json()["error"]["code"] == "IMAGE_TOO_LARGE"


def test_scan_rejects_huge_dimensions_without_decoding():
    # 4000x4000 black PNG compresses to a few KB: a classic decompression bomb shape.
    ok, buf = cv2.imencode(".png", np.zeros((4000, 4000, 3), np.uint8))
    assert ok and len(buf) < 2 * 1024 * 1024
    r = client.post("/api/scan-face", files={"image": ("x.png", buf.tobytes(), "image/png")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "INVALID_IMAGE"  # refused by the decoder cap


def test_scan_rejects_tiny_and_missing():
    ok, buf = cv2.imencode(".png", np.zeros((20, 20, 3), np.uint8))
    r = client.post("/api/scan-face", files={"image": ("x.png", buf.tobytes(), "image/png")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "IMAGE_DIMENSIONS"
    r = client.post("/api/scan-face")
    assert r.status_code == 422 and r.json()["error"]["code"] == "MALFORMED_REQUEST"
