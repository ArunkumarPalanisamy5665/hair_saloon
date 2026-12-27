# StyleAI Requirement Traceability Matrix

| Req ID | Module | Mobile Implementation | Backend Implementation | Database Tables | AI / External | Test Case | Status |
|---|---|---|---|---|---|---|---|
| REQ-01 | 4.1 Auth & Onboarding | `app/(auth)/login.tsx`, `register.tsx`, `onboarding.tsx`, `auth-store.ts` | `routes/auth.ts` | `users`, `user_preferences`, `consents`, `refresh_tokens` | `bcryptjs`, `jsonwebtoken`, `expo-secure-store` | `api.test.ts`, `validation.test.ts` | Implemented & Tested |
| REQ-02 | 4.2 Face Analysis | `app/(tabs)/analyse.tsx` | `routes/media-and-ai.ts` (`/face-analyses`) | `uploaded_assets`, `face_analyses` | MediaPipe Face Landmarker (`analyzer.py`) | `test_ai_pipeline.py` | Implemented & Tested |
| REQ-03 | 4.3 Catalogue & Recommendations | `app/(tabs)/index.tsx`, `try-on.tsx`, `explore.tsx` | `routes/catalogue.ts`, `services/recommendations.ts` | `hairstyles`, `recommendation_feedback` | Deterministic ranking | `api.test.ts` | Implemented & Tested |
| REQ-04 | 4.4 AI Hairstyle Virtual Try-On | `app/(tabs)/try-on.tsx` | `routes/media-and-ai.ts`, `workers/tryon-worker.ts` | `try_on_jobs`, `uploaded_assets` | MediaPipe Hair Segmenter + `transformer.py` | `test_ai_pipeline.py` | Implemented & Tested |
| REQ-05 | 4.5 Hair-Colour Studio | `app/(tabs)/try-on.tsx` (Colour mode + slider) | `routes/media-and-ai.ts` (`/presets/colours`) | `try_on_jobs` | LAB recolor (`recolor.py`) | `test_ai_pipeline.py` | Implemented & Tested |
| REQ-06 | 4.6 Beard & Facial-Hair Studio | `app/(tabs)/try-on.tsx` (Beard mode) | `routes/media-and-ai.ts` (`/presets/beards`) | `try_on_jobs` | Landmark beard mask (`transformer.py`) | `test_ai_pipeline.py` | Implemented & Tested |
| REQ-07 | 4.7 Grooming Assistant & Routines | `app/(tabs)/profile.tsx` | `routes/lifestyle.ts` (`/routines`, `/reminders`, `/stylist-chat`) | `grooming_routines`, `reminders` | Medical guardrail chat | `api.test.ts` | Implemented & Tested |
| REQ-08 | 4.8 Style Discovery & Trends | `app/(tabs)/explore.tsx` | `routes/catalogue.ts` (`/trends`) | `trend_collections`, `hairstyles` | Curated seeded data | `api.test.ts` | Implemented |
| REQ-09 | 4.9 Personal Style Profile | `app/(tabs)/profile.tsx` | `routes/auth.ts`, `routes/lifestyle.ts` | `saved_looks`, `users` | Signed URLs | `api.test.ts` | Implemented & Tested |
| REQ-10 | 4.10 Haircut Calendar & Tracker | `app/(tabs)/profile.tsx` | `routes/lifestyle.ts` (`/haircut-logs`) | `haircut_logs` | Private asset storage | `api.test.ts` | Implemented |
| REQ-11 | 4.11 Salon & Barber Discovery | `app/(tabs)/explore.tsx` | `routes/platform.ts` (`/salons`, `/bookings`) | `salons`, `salon_services`, `bookings` | Seeded verified salons | `schema.ts` | Implemented |
| REQ-12 | 4.12 Community & Sharing | `app/(tabs)/explore.tsx` | `routes/platform.ts` (`/community/*`, `/reports`) | `community_posts`, `post_comments`, `post_likes`, `moderation_reports` | Explicit consent check | `schema.ts` | Implemented |
| REQ-13 | 4.13 Subscriptions & Credits | `app/(tabs)/index.tsx`, `profile.tsx` | `routes/platform.ts` (`/subscriptions/*`) | `subscriptions`, `credit_ledger` | Atomic credit deduction/refund | `workers/tryon-worker.ts` | Implemented |
| REQ-14 | Sec 13 Admin Dashboard | `apps/admin/src/App.tsx` | `routes/admin.ts` | `audit_logs`, all admin tables | RBAC (`admin`, `moderator`) | `api.test.ts` | Implemented & Tested |
