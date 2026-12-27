# StyleAI --- Project Overview

## Product Requirements, Architecture, AI Strategy & Development Roadmap

**Document type:** Product and engineering handoff\
**Status:** Active development (branch: `development`) — blueprint below; live verified status tracked immediately below\
**Last verified:** 2026-12-27\
**Target platforms:** Android and iOS\
**Initial launch strategy:** Global launch\
**Primary audience:** Men and women\
**Product direction:** AI hairstyle, grooming and virtual try-on
platform\
**Mobile stack:** React Native (Expo 52) + TypeScript\
**Backend stack:** Node.js + Fastify + TypeScript + PostgreSQL + Redis/BullMQ\
**AI stack:** Python FastAPI + MediaPipe + pluggable provider architecture (`fal.ai` ready behind config flag)

------------------------------------------------------------------------

## Live Implementation Status (Verified 2026-12-27)

Only items actually verified in code and automated tests are marked **Completed**.

### Verified Automated Checks
- **AI service (`apps/ai-service/.venv/bin/python -m pytest -v`):** `19 passed, 1 warning`
- **API integration tests (`npm test -w @styleai/api` with local PostgreSQL & Redis):** `5 passed, 5 total`
- **Workspace TypeScript typechecks (`npm run typecheck --workspaces --if-present`):** exit `0` across `@styleai/api-client`, `@styleai/config`, `@styleai/shared-types`, `@styleai/api`, `@styleai/admin`, `@styleai/mobile`
- **Config build (`npm run build -w @styleai/config`):** exit `0`

### Completed
- [x] **Monorepo foundation:** Expo React Native mobile app (`apps/mobile`), Fastify API (`apps/api`), Python FastAPI AI service (`apps/ai-service`), React admin app (`apps/admin`), shared packages (`packages/config`, `packages/shared-types`, `packages/api-client`).
- [x] **Auth, ownership isolation & admin RBAC:** Register, login, non-admin blocked from `/admin` (`403`), admin login & overview, account deletion (`DELETE /api/v1/users/me`), medical redirect guardrail in stylist chat.
- [x] **Face analysis pipeline (MediaPipe 478 landmarks):**
  - EXIF orientation transpose & low-light CLAHE detection recovery (`preprocessing/image_loader.py`).
  - Auto upright rotation recovery (90°/180°/270°), blur/resolution/pose/face-count rejection.
  - `FaceAnalysisOutput` now exposes `aligned_bgr` and `rotation_degrees`; `/try-on` uses `aligned_bgr` so landmarks always match the exact image sent to providers.
- [x] **Phase 1 pipeline bug fixes:**
  - `idempotencyKey` retry fix in `apps/api/src/routes/media-and-ai.ts`: queued/validating/processing/succeeded jobs stay deduplicated (no double credit charge), while a `failed` job allows creating a new retry job with the same key without breaking job history.
  - Old compositor cache exclusion: cached `succeeded` results from the deleted `transformer.py` compositor or `landmark_composite` versions other than `2.1.0` are not reused.
  - `landmark_provider.py` (`2.1.0`): added minimal safe Telea old-hair removal, removed the `0.22` opacity cap outside the old hair envelope, uses `ref_analysis.aligned_bgr` when reference images rotate, and raises explicit `RuntimeError` for missing/invalid reference images (no silent unchanged photo fallback).
  - `diffusion_provider.py`: replaced distorting `512x512` resize with aspect-ratio-preserving letterbox pad/unpad helpers (`resize_and_pad_square` / `crop_and_resize_from_square`).
  - Removed duplicated/unused code: deleted `apps/ai-service/app/hairstyle_transfer/` (`transformer.py`, `__init__.py`), migrated `evaluation/benchmark.py` to `ProviderManager`, updated `model_registry.py`, and removed the shadowed `viewerAngleImages` block in `apps/mobile/app/(tabs)/analyse.tsx`.
- [x] **Phase 2 code readiness (zero-cost mode active):**
  - Verified live OpenAPI specs for fal.ai (`fal-ai/image-editing/hair-change` selected over `fal-ai/image-apps-v2/hair-change` because free-text `prompt` covers all 12 seeded catalogue styles and supports `sync_mode: true`).
  - Added `apps/ai-service/app/providers/fal_provider.py` with privacy controls: inline base64 data URI input, `sync_mode: true`, `X-Fal-Store-IO: 0`, and `X-Fal-Object-Lifecycle-Preference` (1-hour TTL, `initial_acl.default: "hide"`).
  - Gated `fal` behind `AI_ENABLE_FAL=false` (default disabled, zero API cost).
  - Disabled `lightx` and `youcam` in `ProviderManager` without editing them (until verified against full official dashboard schemas).
  - Gated `landmark_composite` behind `AI_ALLOW_LOCAL_COMPOSITOR=false` (development only, never a silent fallback).
  - Added `TRYON_ENABLED` (`false` by default) in `@styleai/config` and `POST /api/v1/try-ons` so try-on returns `503 TRYON_DISABLED` with zero credit deduction while disabled.
  - Updated mobile `analyse.tsx` and `try-on.tsx`: face scan and ranked hairstyle suggestions with reference pictures stay working; try-on is marked **Coming soon** with no credit deduction.
  - Updated consent disclosure in `register.tsx`, `try-on.tsx`, and bumped `face_processing` consent version to `1.1` in `usePortraitPicker.ts` to disclose third-party AI processing (`fal.ai`).
  - Added `apps/ai-service/scripts/eval_hairstyles.py` (reads `eval_photos/`, defaults `--limit 3`, writes side-by-side before/after JPEGs + `index.html` to `eval_output/`; both gitignored).
  - Verified mocked `fal.ai` tests, disabled-flag tests, retry/duplicate/cache/refund tests, and `TRYON_ENABLED=false` zero-credit-deduction test.

### Pending / Not Yet Verified
- [ ] **Phase 2 live validation (deferred — zero-cost mode):**
  - Add `FAL_KEY` to `.env` and enable `AI_ENABLE_FAL=true` / `TRYON_ENABLED=true` when ready.
  - Run 1 live `fal.ai` call and the 3-photo evaluation batch (`~$0.12` at `$0.04/image`), review identity/glasses/skin preservation, then run full 20–30 consented photo batch for visual approval.
  - Re-verify `lightx_provider.py` (currently sends `imageBase64` instead of `imageUrl`) and `youcam_provider.py` (currently targets `v1.0` base64 instead of S2S `v2.0` `src_file_id`) against developer-dashboard OpenAPI specs if either provider is needed later.
  - Real GPU/MPS test of `sd15_inpainting` (`diffusion_provider.py`).
- [ ] **Phase 3 — Catalogue & Recommendations:**
  - Replace the 12 Unsplash portraits in `apps/api/src/db/seed.ts` with properly licensed hairstyle reference images (note: seed currently has 12 styles, not 15).
  - Add gender/style preference and hair type inputs (never infer gender from the photo).
  - Enhance ranking by face shape, hair texture, length, and preference with per-item reasons.
- [ ] **Phase 4 — Multi-Angle View:**
  - Replace single-photo flat 2D tilt viewer (`Interactive360Viewer.tsx`); wire `handleCaptureAngle` or real provider-generated views (front, left, right; back only if supported) and label generated views as approximate.
  - Fix drag gestures conflicting with parent `ScrollView`.
  - Remove `360°` wording unless true multi-angle coverage is implemented.
- [ ] **Phase 5 — Packages & Production Hardening:**
  - Run `npm audit` and upgrade/fix `drizzle-orm`, `zod`, `query-string`, and `tar` (documenting breaking changes).
  - Upgrade Expo 52 to latest stable SDK one SDK version at a time.
  - Configure cloud object storage (S3-compatible) for uploads/results and remove any default dev secrets for production.
  - Update `docs/IMPLEMENTATION_STATUS.md` to reflect only verified capabilities.
  - End-to-end physical-device testing (iOS/Android camera, gallery, offline/error handling, accessibility).

------------------------------------------------------------------------

## 1. Product vision

StyleAI is an AI-powered personal hairstyle and grooming assistant. It
helps users understand their facial proportions, discover hairstyles,
preview potential looks on their own photos, organise preferred styles
and maintain grooming routines.

The product must be more useful than a one-time hairstyle filter. Its
long-term value comes from a connected user journey:

**Analyse → Recommend → Try on → Save → Track → Discover → Book**

The application should provide useful recommendations without claiming
that face-shape analysis is an objective measure of attractiveness or a
medical assessment.

### 1.1 Product goals

1.  Help users explore hairstyles that may complement their facial
    proportions and preferences.
2.  Provide a realistic photo-based hairstyle preview while preserving
    the user's identity as much as the model allows.
3.  Offer hair-colour and beard-style previews.
4.  Give users a private place to save and compare looks.
5.  Encourage useful repeat visits through trends, grooming routines and
    haircut reminders.
6.  Establish a scalable platform that can later support salons,
    bookings and community features.
7.  Use open-source or commercially licensed AI components where
    feasible, with licence verification before production use.

### 1.2 Non-goals for the first release

-   Medical diagnosis of hair loss, scalp disease or skin conditions.
-   Claims that an AI result is guaranteed to look exactly like a real
    haircut.
-   Live, photorealistic hair replacement at video frame rate.
-   Building a full social network before validating the core product.
-   Training foundation models from scratch.
-   Using customer photos for model training without separate, explicit
    consent.

------------------------------------------------------------------------

## 2. Target users and use cases

### 2.1 Target audience

The product is intended for adults of all genders and a global audience.
The catalogue and recommendations must support different hair lengths,
textures, styles, cultural preferences and grooming needs.

The product must not assume that a hairstyle is suitable or unsuitable
solely because of gender, ethnicity or skin tone. Recommendations should
be based on relevant style attributes, user preferences and validated
visual compatibility.

### 2.2 Core personas

-   **Style explorer:** Wants to try several hairstyles before visiting
    a barber or salon.
-   **Practical haircut planner:** Wants a clear reference image and
    simple instructions to show a stylist.
-   **Colour explorer:** Wants to preview hair colours before making a
    change.
-   **Grooming planner:** Wants reminders and a simple personal routine.
-   **Returning user:** Wants to compare saved looks and discover new
    styles.
-   **Salon customer:** Wants to share a selected reference with a salon
    and eventually book an appointment.

### 2.3 Primary user journey

1.  User installs the app and reviews the privacy explanation.
2.  User creates an account or continues with an allowed guest
    experience.
3.  User grants camera/photo access only when choosing a feature that
    needs it.
4.  User captures or selects a suitable photo.
5.  The app validates image quality and detects a face.
6.  The app estimates facial landmarks and proportions.
7.  The app presents an approximate face-shape result with an
    explanation and confidence/quality information.
8.  The user selects preferences such as hair length, maintenance level,
    style and occasion.
9.  The recommendation engine returns relevant hairstyle options.
10. The user selects a style and requests an AI preview.
11. The result is shown with an honest AI-generated label and comparison
    controls.
12. The user can save, delete or share the result.
13. The app offers optional style discovery, grooming schedules and
    reminders.

------------------------------------------------------------------------

## 3. Product navigation

Use five primary bottom-navigation tabs. Keep the bottom bar stable
across the main authenticated experience.

  -----------------------------------------------------------------------
  Tab                     Purpose                 Main screens
  ----------------------- ----------------------- -----------------------
  Home                    Personal dashboard and  Dashboard, daily/weekly
                          inspiration             picks, recent activity

  Analyse                 Face scan and analysis  Camera, photo picker,
                                                  image quality, face
                                                  report

  Try-On                  Visual experimentation  Hairstyle, hair colour,
                                                  beard studio, results

  Explore                 Discover styles and     Trends, collections,
                          services                community (later),
                                                  salons (later)

  Profile                 Personal library and    Saved looks, history,
                          account                 tracker, routines,
                                                  subscription, settings
  -----------------------------------------------------------------------

Do not create separate bottom tabs for beard, hair colour, salons,
tracker or chatbot. They are sub-features within the five main tabs.

The Try-On tab may receive visual emphasis, but all navigation controls
must remain accessible and consistent.

------------------------------------------------------------------------

## 4. Functional modules

### 4.1 Authentication and onboarding

**MVP** - Email sign-up and sign-in. - Secure session handling and
sign-out. - Password reset. - Optional social sign-in only after
provider configuration. - Guest browsing for non-sensitive catalogue
content. - Age confirmation and clear privacy consent. - Onboarding
preferences: preferred styles, hair length, maintenance preference and
optional goals. - Account deletion and data export request flow.

**Requirements** - Do not request camera or photo permissions during
initial launch without a clear need. - Explain why each permission is
requested. - Support revocable consent. - Never expose passwords, access
tokens or private image URLs in logs.

### 4.2 Face analysis

**MVP** - Capture photo and upload from gallery. - Detect one primary
face. - Face landmark extraction. - Image quality checks: blur,
lighting, face size, pose and obstruction. - Estimate facial proportions
such as face length, forehead width, cheekbone width and jaw width where
landmarks support reliable measurement. - Approximate face-shape
classification. - Show a plain-language explanation and limitations. -
Allow the user to retake the photo or correct preferences.

**Face-shape labels** - Oval - Round - Square - Heart - Diamond - Oblong

**Important** - Face-shape categories are approximate style descriptors,
not medical or identity classifications. - Do not present a false
precision score. - If image quality is poor or confidence is low, ask
for another photo or show "unable to determine reliably". - Avoid
demographic inference and sensitive-trait classification.

### 4.3 Hairstyle catalogue and recommendation engine

**MVP** - Curated hairstyle catalogue with licensed/original images. -
Metadata: name, description, length, texture compatibility, styling
effort, maintenance, occasion, tags and reference images. - Filter by
short/medium/long, style, maintenance and occasion. - Return a ranked
set of recommendations. - Explain why each result was recommended. -
Save and unsave styles.

**Recommendation inputs** - Facial proportions and approximate
face-shape label. - User-selected hair length and texture. - User
preferences and exclusions. - Maintenance tolerance. - Occasion or
desired look. - Catalogue metadata and quality-reviewed compatibility
rules.

**Implementation approach** - Start with a deterministic, explainable
rules-and-ranking engine. - Do not train a recommendation model until
sufficient consented, high-quality feedback data exists. - Allow users
to rate recommendations as relevant/not relevant. - Do not claim that a
recommendation is objectively best.

### 4.4 AI hairstyle virtual try-on

**MVP** - Select a hairstyle reference from the catalogue. - Submit an
approved user photo and selected reference to the AI service. - Show job
status: queued, processing, succeeded or failed. - Preserve the original
image separately. - Display generated output with "AI-generated preview"
labelling. - Compare original and generated images. - Save or delete the
result. - Provide retry and graceful failure handling.

**Quality requirements** - Preserve facial identity as much as
technically possible. - Avoid changing facial structure, skin tone or
other unrelated attributes. - Handle hairline, ears, glasses, headwear,
curls, coils, waves and different head poses as supported test cases. -
Reject unsupported or poor-quality inputs with useful guidance. - Never
promise exact real-world haircut outcomes.

**Live AR** - Real-time camera overlay is a later enhancement. - Do not
block MVP delivery on photorealistic real-time hair rendering. - A
lightweight 2D overlay can be prototyped separately, but label it as an
approximate preview.

### 4.5 Hair-colour studio

**MVP or early Release 2** - Hair-region mask and colour preview. -
Preset shades and adjustable intensity. - Preserve lighting and hair
texture as far as possible. - Compare original and preview. - Explain
that screen colour and real dye outcomes can differ.

### 4.6 Beard and facial-hair studio

**Release 2** - Beard and moustache style catalogue. - Clean-shaven,
stubble, short beard, full beard, goatee and moustache options. -
Preview where face parsing and image-editing quality support it. - Save
combinations of hairstyle and beard style. - Do not make unsupported
claims about facial-hair growth or biology.

### 4.7 Grooming assistant and routines

**Release 2** - User-created haircare and grooming routines. - Optional
reminders for user-defined schedules. - Hair wash, styling, trim and
beard-maintenance reminders. - General educational content. - Optional
AI chat for non-medical style and grooming questions. - Clearly
distinguish general information from professional advice. - Do not
diagnose hair loss, scalp disease or skin disease.

### 4.8 Style discovery and trends

**Release 2** - Curated style collections. - New and seasonal
collections. - Filters by length, texture, occasion and maintenance. -
Personalised discovery based on saved preferences. - Admin-managed
content and publish dates. - Use only licensed, original or otherwise
authorised images. - Do not scrape celebrity or social-media images
without permission.

### 4.9 Personal style profile

**MVP** - User preferences. - Saved hairstyles and generated previews. -
Recent analysis history. - User-controlled photo/result deletion. -
Privacy and notification preferences.

**Release 2** - Collections and favourites. - Style history and
comparison. - Export/share selected reference images.

### 4.10 Haircut calendar and progress tracker

**Release 2** - Last haircut date entered by the user. - User-defined
next haircut reminder. - Optional progress photos. - Timeline
comparison. - Reminders based on user preferences, not unsupported
predictions. - Do not claim to measure biological hair growth precisely
from arbitrary photos.

### 4.11 Salon and barber discovery

**Release 3** - Salon and barber listings. - Location-based discovery
with permission. - Service catalogue, pricing and opening hours managed
by the business. - Ratings and reviews with moderation. - Appointment
request/booking. - Share selected hairstyle reference with a salon. -
Salon partner profile and management portal. - Booking status,
cancellation and notification workflows.

Do not display fabricated ratings, availability, prices or salon
details. Use a verified provider or business-submitted information.

### 4.12 Community and sharing

**Release 3** - Opt-in public profile. - User-created posts and
transformations. - Like, comment, follow and report. - Moderation and
blocking. - Community challenges and polls. - Private by default;
sharing requires a deliberate user action. - Provide deletion and
reporting controls.

### 4.13 Subscription and monetisation

**Later MVP/Release 2 after core value validation** - Free plan with
limited AI generation credits. - Premium plan with additional generation
credits and convenience features. - Clear credit cost before each
generation. - Purchase restoration on iOS. - Subscription status
validation on the server. - Refund and cancellation support consistent
with store policies. - Optional salon subscriptions or booking
commission in Release 3.

Initial pricing hypotheses for market testing: - Free tier: ₹0. -
Premium test range: ₹149--₹299 per month in India. - Global pricing must
be researched and localised independently.

Do not hard-code pricing or assume these values are validated.

------------------------------------------------------------------------

## 5. MVP scope and release plan

Build the smallest complete experience that proves users value face
analysis, recommendations and virtual try-on.

### Release 1 --- Core MVP

1.  Authentication and onboarding.
2.  Camera and photo picker.
3.  Photo quality validation.
4.  Face landmarks and approximate face-shape analysis.
5.  Hairstyle catalogue.
6.  Explainable recommendation engine.
7.  AI hairstyle try-on pipeline.
8.  Generated result history and deletion.
9.  Basic hair-colour preview if quality is acceptable.
10. Admin content management for hairstyle catalogue.
11. Analytics, crash reporting and privacy controls.

**Planning estimate:** 8--10 weeks for an experienced small team,
subject to model integration, licensing, GPU availability, design
readiness and testing. This is a planning assumption, not a delivery
commitment.

### Release 2 --- Retention and personalisation

1.  Beard studio.
2.  Grooming routines and reminders.
3.  Trend and style discovery.
4.  Saved collections and style history improvements.
5.  Haircut calendar and optional progress timeline.
6.  AI stylist chat with guardrails.
7.  Premium subscription and credit system.

**Planning estimate:** 4--6 additional weeks, depending on scope and
integration complexity.

### Release 3 --- Platform expansion

1.  Salon discovery.
2.  Salon profiles and services.
3.  Appointment workflows.
4.  Salon partner dashboard.
5.  Community feed and moderation.
6.  Referral programme.
7.  Advanced product analytics and personalisation.

**Planning estimate:** 6--8 additional weeks. Booking, payments and
community moderation may extend this.

Estimates must be re-baselined after a technical proof of concept and
team capacity review.

------------------------------------------------------------------------

## 6. Recommended technology architecture

### 6.1 Mobile application

-   React Native.
-   TypeScript with strict type checking.
-   Expo development workflow initially.
-   Use development builds and native modules when required.
-   React Navigation or Expo Router; choose one and use consistently.
-   TanStack Query for server state.
-   Zustand for limited client/UI state.
-   React Hook Form and Zod for forms and validation.
-   Camera and image-picker libraries selected after native
    compatibility review.
-   Secure token storage using platform-backed secure storage.
-   Unit and component tests plus end-to-end tests.

Do not use Expo Go as a requirement for features that need custom native
modules. Use an Expo development build or a bare/native workflow when
necessary.

### 6.2 Backend

-   Node.js LTS, TypeScript and Fastify.
-   PostgreSQL as the primary database.
-   Drizzle ORM or another selected typed database layer.
-   Redis for cache and job coordination.
-   BullMQ for asynchronous AI jobs.
-   Zod for request and environment validation.
-   OpenAPI documentation.
-   Structured logging, request IDs and central error handling.
-   Rate limiting and authentication/authorisation middleware.

Keep the backend modular. Use controller/service/repository boundaries
where they improve maintainability; avoid unnecessary abstraction.

### 6.3 AI inference service

-   Python.
-   PyTorch.
-   FastAPI or another small inference API.
-   MediaPipe for face landmarks where supported.
-   GPU worker for image generation.
-   Separate CPU and GPU workloads where practical.
-   Model registry with exact model version, weight checksum and licence
    record.
-   Queue-based processing; never keep an HTTP request open for a
    long-running generation.
-   Input/output validation and resource limits.

### 6.4 Admin web application

-   React.
-   TypeScript.
-   Vite.
-   Tailwind CSS.
-   TanStack Query.
-   Role-based access.
-   Catalogue, content, user-support, moderation and subscription
    management.

### 6.5 Infrastructure

-   Docker for reproducible services.
-   Managed PostgreSQL or securely operated PostgreSQL.
-   Redis.
-   Object storage for user images and generated results.
-   CDN for public catalogue assets only.
-   Private, short-lived signed URLs for user images.
-   GPU hosting selected after model benchmarking.
-   CI/CD for lint, type-check, tests, build and deployment.
-   Separate development, staging and production environments.

------------------------------------------------------------------------

## 7. High-level architecture

``` text
React Native Mobile App
        |
        | HTTPS / authenticated API
        v
Node.js + Fastify API
        |
        +---- PostgreSQL
        |
        +---- Redis / BullMQ
        |
        +---- Private Object Storage
        |
        +---- Notification Provider
        |
        +---- AI Job Dispatcher
                    |
                    v
             Python AI Service
                    |
          +---------+----------+
          |                    |
          v                    v
    Face Analysis       GPU Image Generation
    / Validation        / Hairstyle Transfer
          |                    |
          +---------+----------+
                    |
                    v
             Private Result Storage
                    |
                    v
             Job Status / Result API
                    |
                    v
             React Native App
```

### Architectural rules

-   Mobile clients never connect directly to PostgreSQL or Redis.
-   Never expose GPU service credentials to the mobile app.
-   AI generation must be asynchronous and idempotent.
-   Use job IDs and explicit job states.
-   Store model/version metadata with each generation.
-   Keep user uploads private.
-   Use signed URLs with short expiry.
-   Delete temporary files after processing according to the retention
    policy.
-   Make AI services replaceable behind stable internal interfaces.

------------------------------------------------------------------------

## 8. AI model strategy and licensing

The project should prefer open-source models and reproducible inference,
but "free to download" does not automatically mean "free for commercial
use".

Every model must pass a documented review of: 1. Source-code licence. 2.
Pretrained-weight licence. 3. Dataset licence and usage restrictions. 4.
Third-party dependency licences. 5. Commercial-use permission. 6.
Redistribution and attribution requirements. 7. Model limitations and
intended use.

### 8.1 Candidate components

  -----------------------------------------------------------------------
  Component               Proposed use            Status
  ----------------------- ----------------------- -----------------------
  MediaPipe Face          Face landmarks and      Candidate; verify
  Landmarker              tracking                current package/model
                                                  licence

  Custom geometry logic   Face proportions and    Build in-house
                          face-shape estimate     

  Hair segmentation model Hair-region mask        Select only after
                                                  commercial weight
                                                  licence review

  HairFastGAN             Hairstyle transfer      Candidate; audit code,
                          proof of concept        weights and
                                                  dependencies

  Stable-Hair             Alternative             Research candidate;
                          hairstyle-transfer      verify exact commercial
                          benchmark               terms

  Custom ranking engine   Hairstyle               Build in-house
                          recommendation          

  Image processing        Colour preview and      Build in-house using
                          comparison              licensed libraries
  -----------------------------------------------------------------------

### 8.2 Reference links

-   MediaPipe documentation:
    https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker
-   MediaPipe repository: https://github.com/google-ai-edge/mediapipe
-   HairFastGAN repository:
    https://github.com/AIRI-Institute/HairFastGAN
-   Stable-Hair repository:
    https://github.com/oneThousand1000/Stable-Hair
-   BiSeNet face-parsing reference:
    https://github.com/zllrunning/face-parsing.PyTorch

These are evaluation references, not blanket approval for commercial
deployment. Re-check the current repository, model-weight and dataset
licences before integrating any candidate. If commercial rights are
unclear, do not ship it; find a commercially licensed alternative or
obtain permission.

### 8.3 AI proof-of-concept gate

Before full app development, prove this flow:

1.  Accept a consented test portrait.
2.  Validate image quality and face count.
3.  Extract landmarks.
4.  Calculate facial proportions.
5.  Produce a face-shape estimate with an uncertainty/quality indicator.
6.  Return a ranked hairstyle list.
7.  Generate one hairstyle transfer preview.
8.  Evaluate identity preservation and visual quality.
9.  Record processing time, GPU memory, failure rate and cost per
    successful generation.

Do not claim a model works at a particular percentage until a documented
benchmark has been run.

### 8.4 Benchmark methodology

Create a consented, representative evaluation set covering: - Different
skin tones. - Straight, wavy, curly and coily hair. - Short, medium and
long hair. - Different head poses. - Glasses and common accessories. -
Indoor and outdoor lighting. - Different phone camera qualities.

Measure separately: - Face detection success rate. - Landmark validity
rate. - Face-shape agreement with reviewed labels. - Hair-mask
quality. - Human-rated hairstyle similarity. - Human-rated image
realism. - Identity preservation. - Failure rate. - Median and p95
processing time. - Cost per successful generation.

Set numerical release thresholds only after the baseline benchmark.
Never report a single overall "AI accuracy" number for unrelated tasks.

------------------------------------------------------------------------

## 9. Backend domain modules and API outline

Use versioned APIs, for example `/api/v1`.

### 9.1 API domains

  -----------------------------------------------------------------------
  Domain                              Example endpoints
  ----------------------------------- -----------------------------------
  Auth                                `POST /auth/register`,
                                      `POST /auth/login`,
                                      `POST /auth/logout`,
                                      `POST /auth/refresh`

  Profile                             `GET /users/me`, `PATCH /users/me`,
                                      `DELETE /users/me`

  Uploads                             `POST /uploads/presign`,
                                      `POST /uploads/complete`

  Face analysis                       `POST /face-analyses`,
                                      `GET /face-analyses/:id`

  Hairstyles                          `GET /hairstyles`,
                                      `GET /hairstyles/:id`

  Recommendations                     `POST /recommendations`,
                                      `GET /recommendations/:id`

  Try-on                              `POST /try-ons`,
                                      `GET /try-ons/:id`,
                                      `DELETE /try-ons/:id`

  Saved looks                         `GET /saved-looks`,
                                      `POST /saved-looks`,
                                      `DELETE /saved-looks/:id`

  Grooming                            `GET /routines`, `POST /routines`,
                                      `PATCH /routines/:id`

  Reminders                           `GET /reminders`,
                                      `POST /reminders`,
                                      `PATCH /reminders/:id`

  Subscriptions                       `GET /subscriptions/me`, provider
                                      webhook endpoints

  Admin                               Protected `/admin/...` endpoints
  -----------------------------------------------------------------------

Endpoint names are illustrative; final contracts should be documented in
OpenAPI before implementation.

### 9.2 AI job lifecycle

Use explicit states:

-   `queued`
-   `validating`
-   `processing`
-   `succeeded`
-   `failed`
-   `cancelled`
-   `expired`

A generation request should return a job ID quickly. The mobile app
polls or subscribes to job status using an approved mechanism. Retry
behaviour must not create duplicate paid jobs.

### 9.3 Data model outline

Core entities may include:

-   `users`
-   `user_preferences`
-   `consents`
-   `uploaded_assets`
-   `face_analyses`
-   `hairstyles`
-   `hairstyle_tags`
-   `hairstyle_recommendations`
-   `try_on_jobs`
-   `generated_assets`
-   `saved_looks`
-   `grooming_routines`
-   `reminders`
-   `subscriptions`
-   `usage_credits`
-   `salons` (Release 3)
-   `salon_services` (Release 3)
-   `bookings` (Release 3)
-   `community_posts` (Release 3)
-   `reports_and_moderation` (Release 3)
-   `audit_logs`

Use UUIDs or another consistent opaque identifier. Add ownership checks
to every user-owned resource. A user must never be able to read another
user's photos, analysis, generated results, saved looks or account data
by changing an ID.

------------------------------------------------------------------------

## 10. Privacy, security and responsible AI

Photos and facial measurements require careful handling. Build privacy
controls into the architecture from the start.

### Mandatory requirements

-   Obtain clear consent before processing face photos.
-   Explain what is processed on-device and what is uploaded.
-   Collect only data required for the requested feature.
-   Keep profiles and uploaded photos private by default.
-   Encrypt data in transit and at rest.
-   Use short-lived signed URLs for private media.
-   Enforce resource ownership on the server.
-   Apply rate limits, upload size limits and image-type validation.
-   Strip unnecessary EXIF metadata where appropriate.
-   Set a documented retention period for original and generated images.
-   Allow users to delete individual photos, results and their account.
-   Propagate deletion to object storage, databases, caches and derived
    assets.
-   Keep access and administrative audit logs without logging image
    contents or secrets.
-   Do not use user photos for model training unless there is separate,
    explicit, informed opt-in consent.
-   Provide a private mode and make community sharing opt-in.
-   Restrict admin access to personal images and record access.
-   Review applicable privacy and data-protection laws in every launch
    market, including India and relevant international jurisdictions.

### AI transparency

-   Label generated images as AI-generated.
-   Explain that face-shape results are estimates.
-   Show uncertainty or request another image when analysis quality is
    low.
-   Do not infer sensitive attributes.
-   Do not rank attractiveness.
-   Do not make medical claims.
-   Avoid presenting recommendations as guaranteed outcomes.

------------------------------------------------------------------------

## 11. Non-functional requirements

### Performance

-   Camera preview should remain responsive on supported devices.
-   Face landmarks should run on-device where practical.
-   Image generation should be asynchronous.
-   Use image resizing and compression before upload.
-   Use pagination for catalogues and feeds.
-   Define measurable p50/p95 latency targets after device and GPU
    benchmarks.

### Reliability

-   AI job retries must be bounded.
-   Failed jobs must return actionable errors.
-   Uploads and generation requests must be idempotent where applicable.
-   Add timeouts, circuit breakers and queue back-pressure.
-   Provide a graceful fallback when the AI service is unavailable.

### Accessibility and localisation

-   Support screen readers and scalable text.
-   Maintain sufficient colour contrast.
-   Do not rely on colour alone to convey state.
-   Prepare internationalisation from the beginning.
-   Store dates, currency and locale-aware content correctly.
-   Launch languages should be selected using market research; do not
    assume English is sufficient for every target market.

### Compatibility

-   Define supported Android and iOS versions after selecting camera and
    AI dependencies.
-   Test low-, mid- and high-range devices.
-   Test different aspect ratios and camera capabilities.
-   Verify native module compatibility in CI.

------------------------------------------------------------------------

## 12. Analytics and product success metrics

Track product value, not just raw screen views.

### Core product metrics

-   Daily active users (DAU).
-   Monthly active users (MAU).
-   Day 1, Day 7 and Day 30 retention.
-   Onboarding completion.
-   Face-analysis completion rate.
-   Recommendation save rate.
-   Try-on request-to-success rate.
-   Generated-result save/share rate.
-   AI generation failure rate.
-   Median and p95 generation time.
-   Cost per successful generation.
-   Free-to-paid conversion.
-   Subscription cancellation.
-   Salon booking conversion when launched.

### Initial hypotheses to validate

The following are planning targets, not guaranteed industry
benchmarks: - D1 retention: 35% or higher. - D7 retention: 20% or
higher. - D30 retention: 10% or higher. - Face-analysis completion: 70%
or higher. - First try-on completion: 50% or higher.

Use analytics cohorts and user interviews to identify why people return
or leave. Do not use manipulative notifications, forced photo uploads or
artificial streak pressure.

------------------------------------------------------------------------

## 13. Admin dashboard requirements

The admin dashboard should support:

### MVP

-   Secure admin authentication and role permissions.
-   Hairstyle catalogue CRUD.
-   Tags, categories and reference images.
-   Content publishing and unpublishing.
-   AI job health and failure monitoring.
-   Basic user-support lookup without unnecessary photo access.
-   Audit logs.

### Later releases

-   Trend and collection management.
-   Subscription and credit reporting.
-   Salon partner management.
-   Booking oversight.
-   Community moderation and reports.
-   Product analytics dashboard.

Administrative actions must be authorised server-side and auditable.

------------------------------------------------------------------------

## 14. Testing and quality strategy

### Mobile tests

-   Unit tests for business logic.
-   Component tests for important UI.
-   Navigation and permission tests.
-   Camera and photo-picker tests on physical devices.
-   Offline, poor-network and interrupted-upload tests.
-   Accessibility checks.
-   End-to-end tests for onboarding, analysis, try-on and deletion.

### Backend tests

-   Unit tests for services and recommendation rules.
-   API integration tests.
-   Authentication and authorisation tests.
-   Cross-user data isolation tests.
-   Upload validation tests.
-   Idempotency and retry tests.
-   Rate-limit tests.
-   Subscription webhook verification tests when billing is added.

### AI tests

-   Fixed, consented evaluation dataset.
-   Regression tests for model/version changes.
-   Image-quality and failure-case tests.
-   Identity-preservation review.
-   Performance and GPU memory tests.
-   Licence and model provenance checks.

### Release gates

A feature is not complete merely because it works on one developer
device. It must pass documented functional, privacy, security,
accessibility and regression tests.

------------------------------------------------------------------------

## 15. Suggested repository structure

Use a monorepo unless team or deployment constraints justify separate
repositories.

``` text
style-ai/
├── apps/
│   ├── mobile/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   ├── navigation/
│   │   │   ├── components/
│   │   │   ├── features/
│   │   │   │   ├── auth/
│   │   │   │   ├── onboarding/
│   │   │   │   ├── face-analysis/
│   │   │   │   ├── hairstyles/
│   │   │   │   ├── recommendations/
│   │   │   │   ├── try-on/
│   │   │   │   ├── hair-colour/
│   │   │   │   ├── beard/
│   │   │   │   ├── grooming/
│   │   │   │   ├── discovery/
│   │   │   │   ├── tracker/
│   │   │   │   └── profile/
│   │   │   ├── services/
│   │   │   ├── state/
│   │   │   ├── hooks/
│   │   │   ├── theme/
│   │   │   └── utils/
│   │   └── tests/
│   ├── api/
│   │   ├── src/
│   │   │   ├── modules/
│   │   │   ├── plugins/
│   │   │   ├── middleware/
│   │   │   ├── config/
│   │   │   └── server.ts
│   │   └── tests/
│   ├── ai-service/
│   │   ├── app/
│   │   │   ├── face_analysis/
│   │   │   ├── segmentation/
│   │   │   ├── hairstyle_transfer/
│   │   │   ├── colour_preview/
│   │   │   ├── evaluation/
│   │   │   └── workers/
│   │   └── tests/
│   └── admin/
│       ├── src/
│       └── tests/
├── packages/
│   ├── shared-types/
│   ├── api-client/
│   └── config/
├── infrastructure/
│   ├── docker/
│   ├── database/
│   ├── deployment/
│   └── monitoring/
├── docs/
│   ├── PROJECT_OVERVIEW.md
│   ├── PRODUCT_REQUIREMENTS.md
│   ├── ARCHITECTURE.md
│   ├── API_SPECIFICATION.md
│   ├── DATABASE_DESIGN.md
│   ├── AI_MODEL_REGISTER.md
│   ├── PRIVACY_AND_SECURITY.md
│   ├── TEST_PLAN.md
│   └── RELEASE_PLAN.md
├── .env.example
├── README.md
└── package.json
```

The exact directory layout may be adapted to the selected tooling, but
keep feature boundaries and service responsibilities clear.

------------------------------------------------------------------------

## 16. Development milestones

  -----------------------------------------------------------------------
  Milestone               Deliverable             Exit criteria
  ----------------------- ----------------------- -----------------------
  M0 --- Discovery        Requirements, UX flows, Scope and risks
                          model/licence review    approved

  M1 --- AI proof of      Face landmarks, shape   Benchmark and quality
  concept                 estimate, one hairstyle report
                          transfer                

  M2 --- Foundation       Repo, CI, environments, Build and security
                          auth, database          baseline pass

  M3 --- Mobile core      Navigation, onboarding, Main flows pass on
                          camera, profile         physical devices

  M4 --- Recommendations  Catalogue and ranking   Relevant, explainable
                          engine                  results

  M5 --- AI try-on        Queue, GPU worker,      End-to-end generation
                          results and deletion    succeeds reliably

  M6 --- MVP hardening    Privacy, analytics,     Release gates pass
                          tests, admin and        
                          monitoring              

  M7 --- Beta             Controlled user test    Feedback and retention
                                                  reviewed

  M8 --- Public launch    Store submissions and   Operational readiness
                          production rollout      confirmed
  -----------------------------------------------------------------------

Do not start all modules in parallel. Complete the AI proof of concept
and licence review early because they are major product risks.

------------------------------------------------------------------------

## 17. Risks and mitigations

  -----------------------------------------------------------------------
  Risk                    Impact                  Mitigation
  ----------------------- ----------------------- -----------------------
  Model licence           Cannot legally ship     Audit code, weights and
  unsuitable for          model                   datasets before
  commercial use                                  integration

  Generated hairstyle     Low user trust          Benchmark models,
  looks unrealistic                               improve masks and
                                                  reject poor inputs

  Face identity changes   Poor user experience    Identity-preservation
                                                  tests and model
                                                  selection

  GPU cost too high       Unsustainable unit      Credits, queueing,
                          economics               resizing and cost
                                                  monitoring

  Slow generation         User abandonment        Async jobs, progress
                                                  states and performance
                                                  targets

  Bias across hair types  Unequal quality         Representative
  or skin tones                                   evaluation set and
                                                  issue tracking

  User photo exposure     Serious privacy harm    Private storage, access
                                                  controls, deletion and
                                                  audits

  Scope becomes too large Delayed launch          Strict MVP scope and
                                                  release gates

  Low repeat usage        Weak retention          Useful discovery, saved
                                                  looks and optional
                                                  reminders

  Third-party             Service interruption    Abstraction layers and
  API/provider change                             fallback strategy
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 18. Instructions for AI coding agents (Antigravity and Codex)

Treat this document as the product and architecture baseline. Do not
attempt to implement every module in one pass.

### Required working method

1.  Inspect the existing repository before changing files.
2.  Report the current structure, existing code, dependencies, test
    status and any conflicts with this specification.
3.  Identify missing product decisions. Do not invent important business
    rules.
4.  Propose a milestone-based implementation plan with file-level
    changes.
5.  Implement one milestone or vertical slice at a time.
6.  Keep mobile, backend, AI service and admin boundaries clear.
7.  Use TypeScript strict mode and typed API contracts.
8.  Validate all external inputs on the server.
9.  Enforce user ownership and role permissions server-side.
10. Add tests with each feature.
11. Run lint, type checks, tests and production builds after changes.
12. Report commands executed and actual results. Never claim a test
    passed if it was not run.
13. Mark unimplemented or unverified functionality clearly.
14. Do not add fake API responses, fabricated model accuracy,
    placeholder success states or hard-coded production credentials.
15. Do not download or integrate model weights until licence and
    provenance have been reviewed.
16. Do not commit secrets, user photos, private keys or large model
    weights.
17. Keep `.env.example` current and validate environment variables at
    startup.
18. Update relevant documentation when APIs, data models or architecture
    change.

### First task for the coding agent

Do not start by generating the entire application.

First produce: - Repository and environment assessment. - Product
requirement gap list. - Architecture proposal. - Model and licence
verification checklist. - AI proof-of-concept plan. - Database entity
proposal. - API contract proposal. - Milestone plan with dependencies
and risks.

Wait for approval before large-scale implementation if the agent is
operating interactively.

### Definition of done for every feature

-   Requirements are implemented.
-   Loading, empty, success and error states exist.
-   Authentication and ownership checks are applied where needed.
-   Input validation is implemented.
-   Relevant tests are added and run.
-   Accessibility and privacy are considered.
-   Logs do not expose secrets or private image content.
-   Documentation is updated.
-   Remaining limitations are explicitly reported.

------------------------------------------------------------------------

## 19. Decisions still requiring confirmation

The following are intentionally left open until discovery or testing:

1.  Final product brand and app-store name.
2.  Minimum supported Android and iOS versions.
3.  Exact authentication providers.
4.  Final mobile navigation/router and state-management libraries.
5.  Commercially usable hair-segmentation model and weights.
6.  Whether HairFastGAN or Stable-Hair passes quality, licence and cost
    evaluation.
7.  GPU provider, region and cost ceiling.
8.  Image retention period and storage region.
9.  Launch languages and country-specific legal requirements.
10. Subscription provider and final pricing.
11. Whether community and salon modules are included in the first public
    launch.
12. Final face-shape benchmark and try-on quality thresholds.

Do not silently turn these open decisions into assumptions. Record the
chosen option and rationale in an Architecture Decision Record (ADR).

------------------------------------------------------------------------

## 20. First implementation objective

The first engineering deliverable is a working AI proof of concept, not
a fully styled mobile application.

**Proof-of-concept acceptance flow:**

-   A user selects a consented portrait.
-   The system validates the photo.
-   Face landmarks are detected.
-   Facial proportions are calculated.
-   An approximate face-shape result is returned.
-   The user receives a small ranked hairstyle list.
-   The user selects a hairstyle.
-   The AI service generates a preview or returns a clear
    unsupported/failure state.
-   The user can compare the original and generated image.
-   The test report records quality, identity preservation, latency,
    failure rate and cost.

After this flow passes agreed quality and licence gates, proceed with
the full MVP.

------------------------------------------------------------------------

## 21. Product success definition

StyleAI is successful when users trust the recommendations, find the
previews useful, save looks they want to try, and return because the app
helps them make real grooming decisions.

The product should prioritise:

1.  Trustworthy face analysis.
2.  Useful and explainable recommendations.
3.  Convincing hairstyle previews.
4.  Strong privacy and user control.
5.  Fast, reliable mobile experience.
6.  Sustainable AI generation costs.
7.  Genuine repeat-use features.

**Product principle:** Build a dependable personal AI stylist first.
Expand into a grooming, discovery and salon platform only after the core
experience is validated.
