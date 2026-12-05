"""Sample the nine sticker regions of a captured, cropped cube-face image.

Contract (version 1), see docs/architecture.md:
- Input: an image (JPEG/PNG/WebP) of the square guide area, <= 2 MiB,
  decoded size between 60x60 and 1024x1024 pixels.
- Cells are row-major (index 0 = top-left as seen by the camera, which equals
  the facelet order when the user follows the scan orientation guide).
- `lab` is CIE L*a*b* (D65): L in 0..100, a/b roughly -128..127.
- `quality` (0..1) is a heuristic: how uniform the sampled patch is. It is not
  a probability.
"""

from __future__ import annotations

import os

# Reject decompression bombs inside the decoder, before allocating huge buffers.
os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", str(1024 * 1024))

import cv2  # noqa: E402
import numpy as np  # noqa: E402

MAX_BYTES = 2 * 1024 * 1024
MIN_SIDE, MAX_SIDE = 60, 1024
CONTRACT_VERSION = 1


class ScanError(Exception):
    def __init__(self, code: str, message: str, status: int = 422):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def decode(data: bytes) -> np.ndarray:
    if len(data) > MAX_BYTES:
        raise ScanError("IMAGE_TOO_LARGE", "Image must be at most 2 MiB.", 413)
    if not data:
        raise ScanError("INVALID_IMAGE", "The uploaded image is empty.")
    is_webp = data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if not (data.startswith(b"\x89PNG") or data.startswith(b"\xff\xd8\xff") or is_webp):
        raise ScanError("INVALID_IMAGE", "Only JPEG, PNG or WebP images are accepted.")
    try:
        img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    except cv2.error:
        img = None
    if img is None:
        raise ScanError("INVALID_IMAGE",
                        f"Could not decode the image (it may be corrupt or larger than {MAX_SIDE}x{MAX_SIDE}).")
    h, w = img.shape[:2]
    if not (MIN_SIDE <= w <= MAX_SIDE and MIN_SIDE <= h <= MAX_SIDE):
        raise ScanError("IMAGE_DIMENSIONS",
                        f"Image must be between {MIN_SIDE} and {MAX_SIDE} pixels per side (got {w}x{h}).")
    return img


def scan_face(data: bytes, sample: float = 0.5) -> dict:
    """`sample` is the fraction of each cell's width/height that is measured
    (centred), which avoids black borders and rounded sticker corners."""
    if not 0.2 <= sample <= 0.8:
        raise ScanError("INVALID_PARAMETER", "sample must be between 0.2 and 0.8.")
    bgr = decode(data)
    h, w = bgr.shape[:2]
    lab_img = cv2.cvtColor(bgr.astype(np.float32) / 255.0, cv2.COLOR_BGR2Lab)

    cells, glare_cells, weak_cells, lightness = [], [], [], []
    for idx in range(9):
        r, c = divmod(idx, 3)
        y0, y1 = int((r + 0.5 - sample / 2) * h / 3), int((r + 0.5 + sample / 2) * h / 3)
        x0, x1 = int((c + 0.5 - sample / 2) * w / 3), int((c + 0.5 + sample / 2) * w / 3)
        lab = lab_img[y0:y1, x0:x1].reshape(-1, 3)
        px = bgr[y0:y1, x0:x1].reshape(-1, 3)

        # Trimmed measurement: drop the darkest 10% (shadow/border) and the
        # brightest 15% (specular glare) by lightness, then take medians.
        lo, hi = np.percentile(lab[:, 0], [10, 85])
        keep = (lab[:, 0] >= lo) & (lab[:, 0] <= hi)
        if keep.sum() < 4:
            keep[:] = True
        lab_k, px_k = lab[keep], px[keep]
        med_lab = np.median(lab_k, axis=0)
        med_rgb = np.median(px_k, axis=0)[::-1]  # OpenCV is BGR

        spread = float(np.sqrt(np.var(lab_k, axis=0).sum()))
        quality = float(np.clip(1.0 - spread / 25.0, 0.0, 1.0))
        saturated = float(np.mean(np.all(px >= 250, axis=1)))
        if 0.10 < saturated < 0.90:  # partial saturation = specular spot; fully saturated is just a bright white sticker
            glare_cells.append(idx)
        if quality < 0.5:
            weak_cells.append(idx)
        lightness.append(float(med_lab[0]))
        cells.append({
            "index": idx,
            "rgb": [int(round(v)) for v in med_rgb],
            "lab": [round(float(v), 2) for v in med_lab],
            "quality": round(quality, 3),
        })

    warnings = []
    if abs(w - h) > 0.1 * max(w, h):
        warnings.append({"code": "NOT_SQUARE", "message": "The image is not square; the grid may be misaligned."})
    if np.median(lightness) < 25:
        warnings.append({"code": "TOO_DARK", "message": "The face looks too dark. Add diffuse light."})
    if glare_cells:
        warnings.append({"code": "GLARE", "message": f"Strong glare on cell(s) {_cells(glare_cells)}. Tilt the cube or soften the light."})
    if weak_cells:
        warnings.append({"code": "UNEVEN_CELLS",
                         "message": f"Cell(s) {_cells(weak_cells)} are not a uniform colour; the face may be misaligned, clipped or blurred."})
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    if cv2.Laplacian(gray, cv2.CV_64F).var() < 15:
        warnings.append({"code": "LOW_DETAIL", "message": "The image looks blurry or low-contrast. Hold the cube still and in focus."})

    return {"version": CONTRACT_VERSION, "width": w, "height": h, "cells": cells, "warnings": warnings}


def _cells(idxs: list[int]) -> str:
    return ", ".join(str(i + 1) for i in idxs)
