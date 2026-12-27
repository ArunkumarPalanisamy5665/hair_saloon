# StyleAI — AI Hairstyle, Grooming & Virtual Try-On Platform

Production monorepo implementing all 12 StyleAI product modules across Mobile (React Native + Expo), Backend (Node.js + Fastify + Drizzle + PostgreSQL + Redis/BullMQ), AI Inference Service (Python + FastAPI + PyTorch + MediaPipe), and Admin Console (React + Vite + Tailwind CSS).

## Repository Structure

- `packages/shared-types`: Shared Zod schemas & TypeScript contracts
- `packages/config`: Environment validation & credit/plan constants
- `packages/api-client`: Typed REST client for Mobile & Admin
- `apps/api`: Fastify API server, Drizzle ORM schema, BullMQ try-on worker, seed script
- `apps/ai-service`: Python 3.12 FastAPI service (MediaPipe Face Landmarker, Hair Segmenter, LAB Hair Recolor, Landmark-Aligned Hair & Beard Transfer)
- `apps/mobile`: React Native + Expo Router mobile app (5 primary bottom tabs)
- `apps/admin`: React + TypeScript + Tailwind admin dashboard
- `infrastructure/docker`: Dockerfiles and `docker-compose.yml`
- `docs/`: Architecture, API, AI model evaluation, security, traceability, test report, and deployment docs

## Quick Start (Local Development)

1. Copy `.env.example` to `.env` and set your PostgreSQL/Redis URLs and secrets.
2. Start PostgreSQL & Redis.
3. Install Node dependencies & build packages:
   ```bash
   npm install
   npm run build:packages
   npm --workspace=@styleai/api run db:push
   npm --workspace=@styleai/api run db:seed
   ```
4. Start the AI service:
   ```bash
   cd apps/ai-service
   .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001
   ```
5. Start the Backend API:
   ```bash
   npm run dev:api
   ```
6. Start the Admin Console:
   ```bash
   npm run dev:admin
   ```
7. Start the Mobile App:
   ```bash
   npm run dev:mobile
   ```
