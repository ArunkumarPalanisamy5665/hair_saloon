# StyleAI Privacy & Security Architecture

## Data Classification & Controls

User portraits, facial landmarks, and generated try-on previews are treated as sensitive personal biometric-adjacent media.

### Implemented Controls

1. **Private-by-Default Storage**: User uploads and AI-generated results are stored in private storage (`storage/private` in dev, private S3 bucket in prod) and never placed on a public CDN.
2. **Short-Lived Signed URLs**: Access to `/api/v1/uploads/:id/file` requires a valid HMAC-SHA256 signature (`SIGNED_URL_SECRET`) bound to `assetId`, `userId`, and `exp` (default 300s) verified via `crypto.timingSafeEqual`.
3. **Server-Side Ownership Enforcement**: Every query for `uploaded_assets`, `face_analyses`, `try_on_jobs`, `saved_looks`, `grooming_routines`, `reminders`, `haircut_logs`, and `bookings` filters by `request.authUser.id`.
4. **Admin Privacy Isolation**: `/api/v1/admin/jobs` and `/api/v1/admin/users` deliberately exclude personal photo URLs and asset keys. Admin actions are recorded in `audit_logs`.
5. **Explicit Consent & No Training by Default**: Registration records `privacy_policy` acceptance and sets `model_training_opt_in = false`. Face analysis verifies `face_processing` consent. Community sharing requires `explicitPublicConsent: true`.
6. **Account Deletion & Data Export**: `GET /api/v1/users/me/export` exports user records; `DELETE /api/v1/users/me` deletes storage objects, database rows (via cascade), and logs the deletion event.
7. **Token & Secret Hygiene**: Passwords hashed with `bcryptjs` (cost 12); refresh tokens hashed with SHA-256 and rotated on use; Fastify logger redacts `authorization`, `password`, and `refreshToken`; mobile stores tokens in `expo-secure-store`.
8. **AI Guardrails**: `/api/v1/stylist-chat` detects medical/diagnostic queries (alopecia, scalp infections, prescriptions) and redirects users to qualified healthcare professionals.
