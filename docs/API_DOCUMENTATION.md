# StyleAI API Documentation (v1)

Interactive OpenAPI / Swagger UI is served at `/docs` when the Fastify server is running.

## Endpoints

### Auth & User Profile
- `POST /api/v1/auth/register` — Register with email, password, 18+ age confirmation, and privacy acceptance
- `POST /api/v1/auth/login` — Authenticate and receive JWT access + refresh tokens
- `POST /api/v1/auth/refresh` — Rotate refresh token and issue new access token
- `POST /api/v1/auth/logout` — Revoke refresh token
- `POST /api/v1/auth/password-reset/request` — Queue password reset
- `GET /api/v1/users/me` — Get profile, preferences, subscription, and consents
- `PATCH /api/v1/users/me` — Update displayName, privateMode, locale
- `PUT /api/v1/users/me/preferences` — Save onboarding & style preferences
- `POST /api/v1/users/me/consents` — Grant or revoke granular consent
- `GET /api/v1/users/me/export` — Export user account data (JSON)
- `DELETE /api/v1/users/me` — Permanently delete account, storage files, and DB records

### Media, Face Analysis & Virtual Try-On
- `POST /api/v1/uploads/presign` — Create private upload slot
- `PUT /api/v1/uploads/:id/content` — Upload image bytes (max 10MB)
- `POST /api/v1/uploads/complete` — Finalize upload and receive short-lived signed URL
- `GET /api/v1/uploads/:id/file` — Fetch private image via HMAC-signed URL
- `DELETE /api/v1/uploads/:id` — Delete uploaded image
- `POST /api/v1/face-analyses` — Run MediaPipe face analysis & proportion estimation
- `GET /api/v1/face-analyses` / `GET /api/v1/face-analyses/:id` — List/fetch analyses
- `POST /api/v1/try-ons` — Queue asynchronous BullMQ try-on job (`hairstyle`, `hair_colour`, `beard`, `combined`) with idempotency & credit deduction
- `GET /api/v1/try-ons` / `GET /api/v1/try-ons/:id` — Poll job status & signed result URL
- `DELETE /api/v1/try-ons/:id` — Delete try-on job & generated result image
- `GET /api/v1/try-ons/presets/colours` & `GET /api/v1/try-ons/presets/beards`

### Catalogue, Recommendations & Discovery
- `GET /api/v1/hairstyles` / `GET /api/v1/hairstyles/:id` — Filterable hairstyle catalogue
- `POST /api/v1/recommendations` — Deterministic explainable ranking engine
- `POST /api/v1/recommendations/feedback` — Submit relevant/not-relevant feedback
- `GET /api/v1/trends` / `GET /api/v1/trends/:slug` — Curated seasonal collections

### Grooming, Tracker, Salons, Community & Subscriptions
- `GET/POST/DELETE /api/v1/saved-looks`
- `GET/POST/DELETE /api/v1/routines`
- `GET/POST/PATCH/DELETE /api/v1/reminders`
- `GET/POST/DELETE /api/v1/haircut-logs`
- `POST /api/v1/stylist-chat` — Non-medical grooming assistant with diagnostic guardrails
- `GET /api/v1/salons`, `GET /api/v1/salons/:id`, `GET/POST/PATCH /api/v1/bookings`
- `GET/POST/DELETE /api/v1/community/posts`, `POST /api/v1/community/posts/:id/like`, `POST /api/v1/community/posts/:id/comments`, `POST /api/v1/reports`
- `GET /api/v1/subscriptions/me`, `POST /api/v1/subscriptions/checkout`, `POST /api/v1/subscriptions/restore`

### Admin (`/api/v1/admin/*`, requires `admin` or `moderator` role)
- `GET /api/v1/admin/overview`
- `GET/POST/PATCH/DELETE /api/v1/admin/hairstyles`
- `POST /api/v1/admin/trends`
- `GET /api/v1/admin/jobs`
- `GET /api/v1/admin/users`
- `GET/PATCH /api/v1/admin/reports`
- `POST /api/v1/admin/salons`
- `GET /api/v1/admin/audit-logs`
