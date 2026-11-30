#!/usr/bin/env python3
"""Pixel-diff the captured app against the reference screenshot.

Usage: python3 scripts/diff.py [--ref PATH] [--actual PATH] [--out DIR]

Reports overall similarity plus per-region scores (title bar, sidebar, tab strip,
page header, document). Any visual change should be validated with this.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_REF = ROOT / "docs" / "ref" / "notion-reference.webp"
DEFAULT_ACTUAL = ROOT / "docs" / "visual-regression" / "actual.png"
DEFAULT_OUT = ROOT / "docs" / "visual-regression"

# Region map in CSS pixels (reference is 1470x1164 after downscale).
REGIONS = [
    ("titlebar", 0, 0, 1470, 31),
    ("tabstrip", 240, 31, 1470, 62),
    ("pageheader", 240, 62, 1470, 110),
    ("sidebar", 0, 31, 240, 1164),
    ("document", 240, 110, 1470, 1164),
]


def load_rgb(path: Path) -> Image.Image:
    return Image.open(path).convert("RGB")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref", type=Path, default=DEFAULT_REF)
    ap.add_argument("--actual", type=Path, default=DEFAULT_ACTUAL)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--threshold", type=float, default=0.12)
    args = ap.parse_args()

    if not args.actual.exists():
        print(f"missing capture: {args.actual}\nrun `npm run capture` first", file=sys.stderr)
        return 2

    actual_img = load_rgb(args.actual)
    ref_img = load_rgb(args.ref).resize(actual_img.size, Image.LANCZOS)

    actual = np.asarray(actual_img).astype(np.int16)
    ref = np.asarray(ref_img).astype(np.int16)
    h, w, _ = actual.shape

    delta = np.abs(actual - ref).max(axis=2)
    mask = delta > int(args.threshold * 255)

    def score(region_mask: np.ndarray) -> tuple[float, int]:
        total = int(region_mask.sum())
        if total == 0:
            return 100.0, 0
        bad = int((mask & region_mask).sum())
        return 100.0 * (1 - bad / total), bad

    full = np.ones((h, w), dtype=bool)
    overall, bad_px = score(full)

    print(f"\nreference: {args.ref.name}  →  {w}x{h}")
    print(f"actual   : {args.actual.name}\n")
    print(f"{'region':<12}{'similarity':>12}{'diff pixels':>14}")
    print("-" * 40)
    print(f"{'ALL':<12}{overall:>11.2f}%{bad_px:>14,}")

    regions = [("titlebar", 0, 0, w, 31), ("tabstrip", 240, 31, w, 62),
               ("pageheader", 240, 62, w, 110), ("sidebar", 0, 31, 240, h),
               ("document", 240, 110, w, h)]
    for name, x0, y0, x1, y1 in regions:
        if x1 <= x0 or y1 <= y0:
            continue
        rm = np.zeros((h, w), dtype=bool)
        rm[max(0, y0):min(h, y1), max(0, x0):min(w, x1)] = True
        s, b = score(rm)
        print(f"{name:<12}{s:>11.2f}%{b:>14,}")

    # The app moved the tab strip into the title bar, so the page content sits a
    # constant number of pixels higher than in the reference. Report the best
    # vertical alignment so the number still measures content fidelity.
    best = (0, -1.0)
    for offset in range(-48, 49):
        if offset >= 0:
            a = actual[offset:h, :]
            r = ref[0:h - offset, :]
        else:
            a = actual[0:h + offset, :]
            r = ref[-offset:h, :]
        d = np.abs(a - r).max(axis=2)
        score = 100.0 * (1 - (d > int(args.threshold * 255)).mean())
        if score > best[1]:
            best = (offset, score)

    args.out.mkdir(parents=True, exist_ok=True)

    overlay = np.asarray(actual_img).copy()
    overlay[mask] = [255, 0, 0]
    Image.fromarray(overlay).save(args.out / "diff.png")

    # Side-by-side for eyeballing: reference | actual | diff
    sheet = Image.new("RGB", (w * 3 + 40, h), (255, 255, 255))
    sheet.paste(ref_img, (0, 0))
    sheet.paste(actual_img, (w + 20, 0))
    sheet.paste(Image.fromarray(overlay), (w * 2 + 40, 0))
    sheet.save(args.out / "compare.png")

    print(f"\nbest vertical alignment: {best[0]:+d}px → {best[1]:.2f}%")
    print(f"wrote {args.out.relative_to(ROOT)}/diff.png and compare.png")
    return 0 if overall >= 99.0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
