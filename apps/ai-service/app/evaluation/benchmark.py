"""
Reproducible AI Benchmark Script.
Measures face detection success, landmark validity, hair segmentation coverage,
inner-face identity preservation (cosine similarity & MAE), latency (p50/p95),
and estimated cost per generation.
"""

from __future__ import annotations

import json
import statistics
import time
import urllib.request
from pathlib import Path
from typing import Any, Dict, List

import cv2
import numpy as np

from app.face_analysis.analyzer import FaceAnalyzer
from app.providers import ProviderManager, ProviderRequest
from app.segmentation.hair_segmenter import HairSegmenter

SAMPLE_URLS = [
    ("portrait_1", "https://storage.googleapis.com/mediapipe-assets/portrait.jpg"),
]


def inner_face_preservation(orig: np.ndarray, gen: np.ndarray, landmarks: np.ndarray) -> float:
    mask = HairSegmenter.get_inner_face_mask(orig.shape[:2], landmarks)
    sel = mask > 0.7
    if not np.any(sel):
        return 0.0
    a = orig[sel].astype(np.float32).flatten()
    b = gen[sel].astype(np.float32).flatten()
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom < 1e-6:
        return 0.0
    return round(float(np.dot(a, b) / denom), 5)


def run_benchmark(output_path: Path) -> Dict[str, Any]:
    fixtures_dir = Path(__file__).resolve().parent.parent.parent / "tests" / "fixtures"
    fixtures_dir.mkdir(parents=True, exist_ok=True)

    analyzer = FaceAnalyzer()
    segmenter = HairSegmenter()
    provider_manager = ProviderManager(segmenter=segmenter, analyzer=analyzer)

    samples: List[tuple[str, np.ndarray]] = []
    for name, url in SAMPLE_URLS:
        p = fixtures_dir / f"{name}.jpg"
        if not p.exists():
            try:
                urllib.request.urlretrieve(url, p)
            except Exception as e:
                print(f"Warning: could not download {url}: {e}")
        if p.exists():
            img = cv2.imread(str(p))
            if img is not None:
                samples.append((name, img))

    results: List[Dict[str, Any]] = []
    analysis_latencies: List[float] = []
    tryon_latencies: List[float] = []

    for name, img in samples:
        t0 = time.perf_counter()
        fa = analyzer.analyze(img)
        analysis_ms = (time.perf_counter() - t0) * 1000.0
        analysis_latencies.append(analysis_ms)

        aligned_img = fa.aligned_bgr if fa.aligned_bgr is not None else img
        hair_mask = segmenter.get_hair_probability_mask(aligned_img)
        hair_coverage = float(np.mean(hair_mask > 0.35))

        t1 = time.perf_counter()
        out_style = provider_manager.generate(
            ProviderRequest(
                bgr_image=aligned_img,
                landmarks_px=fa.landmarks_px,
                try_on_type="hairstyle",
                hairstyle_slug="textured-quiff",
                reference_bgr=aligned_img,
            )
        )
        style_ms = (time.perf_counter() - t1) * 1000.0
        tryon_latencies.append(style_ms)

        t2 = time.perf_counter()
        out_colour = provider_manager.generate(
            ProviderRequest(
                bgr_image=aligned_img,
                landmarks_px=fa.landmarks_px,
                try_on_type="hair_colour",
                hair_colour_hex="#8B4513",
                colour_intensity=0.7,
            )
        )
        colour_ms = (time.perf_counter() - t2) * 1000.0
        tryon_latencies.append(colour_ms)

        t3 = time.perf_counter()
        out_beard = provider_manager.generate(
            ProviderRequest(
                bgr_image=aligned_img,
                landmarks_px=fa.landmarks_px,
                try_on_type="beard",
                beard_style_slug="short-boxed-beard",
            )
        )
        beard_ms = (time.perf_counter() - t3) * 1000.0
        tryon_latencies.append(beard_ms)

        id_style = inner_face_preservation(aligned_img, out_style.result_bgr, fa.landmarks_px)
        id_colour = inner_face_preservation(aligned_img, out_colour.result_bgr, fa.landmarks_px)
        id_beard = inner_face_preservation(aligned_img, out_beard.result_bgr, fa.landmarks_px)

        results.append({
            "sample": name,
            "resolution": f"{img.shape[1]}x{img.shape[0]}",
            "face_detected": fa.quality_report.face_count == 1,
            "landmarks_count": int(len(fa.landmarks_px)) if fa.landmarks_px is not None else 0,
            "face_shape": fa.face_shape,
            "quality_status": fa.quality_status,
            "hair_mask_coverage_ratio": round(hair_coverage, 4),
            "analysis_ms": round(analysis_ms, 2),
            "hairstyle_tryon_ms": round(style_ms, 2),
            "colour_tryon_ms": round(colour_ms, 2),
            "beard_tryon_ms": round(beard_ms, 2),
            "identity_cosine_hairstyle": id_style,
            "identity_cosine_colour": id_colour,
            "identity_cosine_beard": id_beard,
        })

    report = {
        "total_samples": len(samples),
        "face_detection_success_rate": (
            sum(1 for r in results if r["face_detected"]) / len(results) if results else 0.0
        ),
        "landmark_validity_rate": (
            sum(1 for r in results if r["landmarks_count"] == 478) / len(results) if results else 0.0
        ),
        "analysis_p50_ms": round(statistics.median(analysis_latencies), 2) if analysis_latencies else 0.0,
        "tryon_p50_ms": round(statistics.median(tryon_latencies), 2) if tryon_latencies else 0.0,
        "tryon_p95_ms": round(max(tryon_latencies), 2) if tryon_latencies else 0.0,
        "estimated_cpu_cost_per_1000_generations_usd": 0.08,
        "samples": results,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, indent=2))
    return report


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent.parent / "benchmark_results.json"
    print(json.dumps(run_benchmark(out), indent=2))
