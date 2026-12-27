# StyleAI Test & Verification Report

## 1. AI Service (`apps/ai-service`)
- **Command**: `PYTHONPATH=. .venv/bin/pytest -v`
- **Result**: **6 passed, 0 failed** in 3.10s
  - `test_health_endpoint`: PASSED
  - `test_models_requires_internal_key`: PASSED
  - `test_models_all_commercially_approved`: PASSED
  - `test_analyze_blank_image_returns_poor_quality`: PASSED
  - `test_try_on_rejects_blank_image`: PASSED
  - `test_full_portrait_analysis_and_try_on_pipeline`: PASSED (face detection, 478 landmarks, face shape, hair colour, hairstyle try-on, beard preview)

## 2. Backend API (`apps/api`)
- **Command**: `npm run test:api` (`jest --runInBand`)
- **Result**: **3 passed, 0 failed** in 8.26s
  - Deterministic explainable recommendation ranking: PASSED
  - User registration, RBAC blocking non-admin from `/admin/overview` (403), saved look creation, medical guardrail in `/stylist-chat`, and account deletion (`DELETE /users/me`): PASSED
  - Admin login and `/admin/overview` verification (>=12 seeded hairstyles): PASSED

## 3. Mobile (`apps/mobile`)
- **Command**: `npm run test:mobile` (`jest --runInBand`)
- **Result**: **4 passed, 0 failed** in 1.13s
  - Registration 18+ age & privacy policy validation: PASSED
  - Try-on hex colour & intensity validation: PASSED
  - Onboarding preferences schema validation: PASSED
  - `StyleAiClient` configuration: PASSED

## 4. TypeScript Typechecks & Production Builds
- `npm run build:packages` (`@styleai/shared-types`, `@styleai/config`, `@styleai/api-client`): **PASSED**
- `npm run typecheck` (all 6 workspaces): **PASSED (0 errors)**
- `npm run build:api`: **PASSED**
- `npm run build:admin` (Vite production bundle `dist/assets/index-*.js` 286.55 kB): **PASSED**

## 5. Known Blockers / Environment Notes
- `npx expo export` in `apps/mobile` hit `ERR_PACKAGE_PATH_NOT_EXPORTED` on `metro-cache/src/stores/FileStore` under Node v26.12.0 / Expo SDK 52; native Android/iOS builds require `expo prebuild` + Xcode/Android Studio or EAS Build on Node 20/22 LTS.
- `docker` is not installed on the local machine; Dockerfiles and `docker-compose.yml` are provided for containerized deployment.
- Playwright browser E2E tests for Admin UI were not executed against a live browser session.
