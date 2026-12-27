"""
Batch Evaluation Script for fal.ai Hairstyle Generation.

Reads consented portraits from `apps/ai-service/eval_photos/`,
runs `FalHairstyleProvider` (with X-Fal-Store-IO: 0, short TTL, sync_mode=True),
writes side-by-side before/after JPEGs and an `index.html` review sheet to
`apps/ai-service/eval_output/`.

Usage:
    .venv/bin/python scripts/eval_hairstyles.py --limit 3
    .venv/bin/python scripts/eval_hairstyles.py --style-slug layered-bob --limit 25
"""

from __future__ import annotations

import argparse
import html
import sys
import time
from pathlib import Path

import cv2
import numpy as np

SERVICE_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVICE_ROOT))

from app.config import settings
from app.face_analysis.analyzer import FaceAnalyzer
from app.preprocessing import decode_image_with_exif
from app.providers.base import ProviderRequest
from app.providers.fal_provider import FalHairstyleProvider

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def make_side_by_side(before_bgr: np.ndarray, after_bgr: np.ndarray) -> np.ndarray:
    h = before_bgr.shape[0]
    if after_bgr.shape[0] != h:
        scale = h / float(after_bgr.shape[0])
        new_w = max(1, int(round(after_bgr.shape[1] * scale)))
        after_bgr = cv2.resize(after_bgr, (new_w, h), interpolation=cv2.INTER_AREA)
    return np.hstack([before_bgr, after_bgr])


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate fal.ai hairstyle try-on on consented photos.")
    parser.add_argument("--input-dir", type=Path, default=SERVICE_ROOT / "eval_photos")
    parser.add_argument("--output-dir", type=Path, default=SERVICE_ROOT / "eval_output")
    parser.add_argument("--limit", type=int, default=3, help="Max photos to process (default: 3).")
    parser.add_argument("--style-slug", type=str, default="textured-quiff")
    parser.add_argument("--style-name", type=str, default="Textured Quiff")
    parser.add_argument(
        "--style-description",
        type=str,
        default="Clean tapered sides with natural volume and textured movement on top.",
    )
    args = parser.parse_args()

    if not settings.fal_key or not settings.fal_key.strip():
        print("ERROR: FAL_KEY is not set in environment or .env", file=sys.stderr)
        return 1

    args.input_dir.mkdir(parents=True, exist_ok=True)
    args.output_dir.mkdir(parents=True, exist_ok=True)

    photos = sorted(p for p in args.input_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
    if not photos:
        print(f"No images found in {args.input_dir}. Add consented JPG/PNG/WebP portraits and rerun.")
        return 1

    selected = photos[: max(1, args.limit)]
    est_total = len(selected) * FalHairstyleProvider.estimated_cost_usd
    print(f"Found {len(photos)} photo(s); running {len(selected)} photo(s).")
    print(f"Style: {args.style_name} ({args.style_slug})")
    print(f"Estimated cost: ${est_total:.2f} (${FalHairstyleProvider.estimated_cost_usd:.2f}/image)")

    analyzer = FaceAnalyzer()
    provider = FalHairstyleProvider()

    rows_html: list[str] = []
    succeeded = 0
    failed = 0

    for photo_path in selected:
        print(f"\nProcessing {photo_path.name}...")
        raw = photo_path.read_bytes()
        decoded = decode_image_with_exif(raw, max_dimension=settings.max_image_dimension)
        analysis = analyzer.analyze(decoded.bgr)
        aligned = analysis.aligned_bgr if analysis.aligned_bgr is not None else decoded.bgr
        if analysis.landmarks_px is None:
            print(f"  SKIP/FAIL: no face detected ({analysis.quality_report.issues})")
            failed += 1
            rows_html.append(
                f"<tr><td>{html.escape(photo_path.name)}</td><td colspan='2'>FAILED: No face detected</td></tr>"
            )
            continue

        t0 = time.perf_counter()
        try:
            result = provider.generate(
                ProviderRequest(
                    bgr_image=aligned,
                    landmarks_px=analysis.landmarks_px,
                    try_on_type="hairstyle",
                    hairstyle_slug=args.style_slug,
                    hairstyle_name=args.style_name,
                    hairstyle_description=args.style_description,
                )
            )
            elapsed_s = time.perf_counter() - t0
            out_name = f"{photo_path.stem}_{args.style_slug}_compare.jpg"
            out_path = args.output_dir / out_name
            cv2.imwrite(str(out_path), make_side_by_side(aligned, result.result_bgr), [int(cv2.IMWRITE_JPEG_QUALITY), 92])
            succeeded += 1
            print(f"  OK in {elapsed_s:.2f}s -> {out_path}")
            rows_html.append(
                f"<tr><td>{html.escape(photo_path.name)}<br><small>{elapsed_s:.2f}s | {html.escape(analysis.face_shape)}</small></td>"
                f"<td><img src='{html.escape(out_name)}' style='max-width:960px;height:auto;border-radius:8px'/></td></tr>"
            )
        except Exception as exc:
            failed += 1
            print(f"  ERROR: {exc}")
            rows_html.append(
                f"<tr><td>{html.escape(photo_path.name)}</td><td>ERROR: {html.escape(str(exc))}</td></tr>"
            )

    actual_cost = succeeded * FalHairstyleProvider.estimated_cost_usd
    review_html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>StyleAI Evaluation — {html.escape(args.style_name)}</title>
  <style>
    body {{ font-family: system-ui, sans-serif; background: #111; color: #eee; padding: 24px; }}
    table {{ border-collapse: collapse; width: 100%; }}
    td, th {{ border: 1px solid #333; padding: 12px; vertical-align: top; }}
  </style>
</head>
<body>
  <h1>StyleAI fal.ai Evaluation — {html.escape(args.style_name)}</h1>
  <p>Succeeded: {succeeded} | Failed: {failed} | Estimated spend: ${actual_cost:.2f}</p>
  <table>
    <tr><th>Photo</th><th>Before (Left) / After (Right)</th></tr>
    {''.join(rows_html)}
  </table>
</body>
</html>"""
    html_path = args.output_dir / "index.html"
    html_path.write_text(review_html, encoding="utf-8")

    print(f"\nDone. Succeeded: {succeeded}, Failed: {failed}, Estimated spend: ${actual_cost:.2f}")
    print(f"Review sheet: {html_path}")
    return 0 if failed == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
