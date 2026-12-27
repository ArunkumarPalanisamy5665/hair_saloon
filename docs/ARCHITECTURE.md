# StyleAI Architecture

## System Overview

```text
React Native Mobile App (Expo)        React Admin Console (Vite)
            |                                    |
            +----------------+-------------------+
                             | HTTPS / JWT
                             v
              Node.js + Fastify API (:3001)
                |         |          |
         PostgreSQL     Redis     Private Object Storage
        (Drizzle ORM)  (BullMQ)   (Signed URLs, 30d TTL)
                          |
                          v
                 BullMQ Try-On Worker
                          | X-Internal-Key
                          v
             Python FastAPI AI Service (:8001)
         (MediaPipe Face Landmarker + Hair Segmenter +
          LAB Hair Recolor + Geometry/SD1.5 Transfer)
```

## Key Architectural Decisions (ADRs)

1. **Monorepo with Shared Contracts (`@styleai/shared-types`)**: Single source of truth for Zod validation schemas and TypeScript DTOs across Fastify, Mobile, and Admin.
2. **Asynchronous AI Try-On Queue (BullMQ)**: Image generation never blocks HTTP request threads. Jobs transition through `queued -> validating -> processing -> succeeded | failed` with idempotency keys and automatic credit refunds on terminal failure.
3. **Strict Service Boundaries**: Mobile and Admin never connect directly to PostgreSQL, Redis, or the Python AI service. All AI internal keys and storage signing secrets stay server-side.
4. **Commercial-First AI Model Selection**: HairFastGAN (`ffhq.pkl` / NVIDIA non-commercial) and `face-parsing.PyTorch` (CelebAMask-HQ non-commercial) were explicitly rejected in favour of Apache-2.0 MediaPipe models and CreativeML Open RAIL-M SD 1.5 + Apache-2.0 IP-Adapter.
