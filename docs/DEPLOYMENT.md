# StyleAI Deployment Guide

## Prerequisites

- Docker & Docker Compose (or managed PostgreSQL 16 + Redis 7 + Node.js 20+ + Python 3.12)
- Production secrets generated with `openssl rand -hex 32` for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SIGNED_URL_SECRET`, and `AI_SERVICE_INTERNAL_KEY`.

## Docker Compose Deployment

```bash
cp .env.example .env
# Edit .env with production secrets
docker compose -f infrastructure/docker/docker-compose.yml up -d --build
```

## Database Migrations & Initial Seed

```bash
npm --workspace=@styleai/api run db:push
npm --workspace=@styleai/api run db:seed
```

## Mobile Builds (Android & iOS)

1. Configure `EXPO_PUBLIC_API_URL` to point to your HTTPS API domain.
2. Run EAS Build or local native builds:
   ```bash
   cd apps/mobile
   npx expo prebuild
   npx eas-cli build --platform android --profile production
   npx eas-cli build --platform ios --profile production
   ```
   (For local verification without EAS cloud: `npx expo export --platform android --platform ios` or Xcode/Gradle native builds.)
