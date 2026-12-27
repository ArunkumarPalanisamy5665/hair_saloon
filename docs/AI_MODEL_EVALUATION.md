# StyleAI AI Model Evaluation & Licence Verification

## 1. Licence Verification Matrix

| Component | Repository / Source | Code Licence | Pretrained Weights / Dataset Licence | Commercial Status | Decision |
|---|---|---|---|---|---|
| MediaPipe Face Landmarker | `google-ai-edge/mediapipe` (`face_landmarker.task`) | Apache-2.0 | Apache-2.0 | Permitted | **APPROVED** |
| MediaPipe Hair Segmenter | `google-ai-edge/mediapipe` (`hair_segmenter.tflite`) | Apache-2.0 | Apache-2.0 | Permitted | **APPROVED** |
| StyleAI Geometry Classifier | `apps/ai-service/app/face_analysis/analyzer.py` | Proprietary | N/A (deterministic geometry) | Permitted | **APPROVED** |
| StyleAI LAB Hair Recolor | `apps/ai-service/app/colour_preview/recolor.py` | Proprietary | N/A (CIE LAB transform) | Permitted | **APPROVED** |
| StyleAI Landmark Hair & Beard Compositor | `apps/ai-service/app/hairstyle_transfer/transformer.py` | Proprietary | N/A (OpenCV + MediaPipe) | Permitted | **APPROVED** |
| Stable Diffusion v1.5 Inpainting + IP-Adapter | `stable-diffusion-v1-5/stable-diffusion-inpainting` + `h94/IP-Adapter` | Apache-2.0 | CreativeML Open RAIL-M + Apache-2.0 | Permitted (use-based restrictions apply) | **APPROVED (Optional GPU mode)** |
| HairFastGAN | `AIRI-Institute/HairFastGAN` | MIT | NVIDIA StyleGAN2 (`ffhq.pkl`) + FFHQ CC BY-NC-SA 4.0 | **Non-commercial only** | **REJECTED** |
| BiSeNet Face Parsing | `zllrunning/face-parsing.PyTorch` | MIT | CelebAMask-HQ (Non-commercial research only) | **Non-commercial only** | **REJECTED** |

## 2. Reproducible Benchmark Results (`apps/ai-service/benchmark_results.json`)

Executed via `PYTHONPATH=. .venv/bin/python -m app.evaluation.benchmark` on Apple Silicon (CPU/XNNPACK):

- **Sample**: `portrait_1` (`820x1024`, MediaPipe test portrait)
- **Face detection success rate**: `1.0` (100%)
- **Landmark validity rate**: `1.0` (478/478 landmarks)
- **Face analysis p50 latency**: `49.23 ms`
- **Hairstyle try-on latency**: `90.91 ms` (Inner-face identity cosine similarity: `1.0`)
- **Hair colour try-on latency**: `59.02 ms` (Inner-face identity cosine similarity: `1.0`)
- **Beard try-on latency**: `49.37 ms` (Inner-face identity cosine similarity: `0.9953`)
- **Estimated CPU compute cost**: ~\$0.08 per 1,000 generations

> Note: Human visual evaluation across diverse skin tones, curly/coily/wavy/straight textures, glasses, and lighting conditions should be expanded with a larger consented portrait dataset prior to public launch.
