import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import IORedis from 'ioredis';
import { parseApiEnv } from '@styleai/config';
import { buildApp } from '../src/app';
import { seedDatabase, SAMPLE_HAIRSTYLES } from '../src/db/seed';
import { creditLedger, hairstyles, subscriptions, tryOnJobs, uploadedAssets } from '../src/db/schema';
import { rankHairstyles } from '../src/services/recommendations';
import { createTryOnWorker } from '../src/workers/tryon-worker';
import { Queue } from 'bullmq';
import { TRY_ON_QUEUE_NAME, TryOnQueuePayload } from '../src/workers/tryon-worker';

const testEnv = parseApiEnv({
  NODE_ENV: 'test',
  API_PORT: '3099',
  API_HOST: '127.0.0.1',
  API_PUBLIC_URL: 'http://127.0.0.1:3099',
  CORS_ORIGINS: 'http://localhost:5173',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://dreamstechnologies@localhost:5432/styleai_test',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'test-access-secret-minimum-32-chars-ok',
  JWT_REFRESH_SECRET: 'test-refresh-secret-minimum-32-chars-ok',
  SIGNED_URL_SECRET: 'test-signed-url-secret-minimum-32-chars',
  STORAGE_DRIVER: 'local',
  STORAGE_LOCAL_DIR: './storage/test-private',
  AI_SERVICE_URL: 'http://127.0.0.1:8001',
  AI_SERVICE_INTERNAL_KEY: 'test-ai-internal-key-minimum-32-chars',
  TRYON_ENABLED: 'true',
  ADMIN_SEED_EMAIL: 'admin@styleai.app',
  ADMIN_SEED_PASSWORD: 'Admin@StyleAI2026!',
});

describe('StyleAI API Integration & Recommendation Tests', () => {
  let ctx: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    ctx = await buildApp({ env: testEnv, enableWorker: false });
    await seedDatabase(ctx.db, testEnv.ADMIN_SEED_EMAIL, testEnv.ADMIN_SEED_PASSWORD);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('ranks hairstyles deterministically with explainable reasons', () => {
    const catalogue = SAMPLE_HAIRSTYLES.map((s, idx) => ({
      ...s,
      id: `00000000-0000-0000-0000-00000000000${idx}`,
      length: s.length as 'short' | 'medium' | 'long',
      textures: s.textures as Array<'straight' | 'wavy' | 'curly' | 'coily' | 'any'>,
      styleCategories: s.styleCategories as Array<'feminine' | 'masculine' | 'unisex'>,
      maintenance: s.maintenance as 'low' | 'medium' | 'high',
      occasions: s.occasions as Array<'everyday' | 'professional' | 'formal' | 'athletic' | 'creative'>,
      compatibleFaceShapes: s.compatibleFaceShapes as Array<'oval' | 'round' | 'square' | 'heart' | 'diamond' | 'oblong'>,
      isPublished: true,
      isSampleCatalogue: true,
      createdAt: new Date().toISOString(),
    }));

    const ranked = rankHairstyles(catalogue, {
      faceShape: 'round',
      stylePreference: 'masculine',
      preferredLength: 'short',
      hairTexture: 'wavy',
      maintenanceTolerance: 'medium',
      exclusions: ['buzz'],
      limit: 5,
    });

    expect(ranked.length).toBe(5);
    expect(ranked.every((r) => !r.hairstyle.slug.includes('buzz'))).toBe(true);
    expect(ranked[0].reasons.length).toBeGreaterThan(0);
    expect(ranked[0].hairstyle.imageLicense).toContain('Unsplash');
    expect(ranked[0].reasons.some((r) => r.includes('masculine'))).toBe(true);
    expect(ranked[0].reasons.some((r) => r.includes('wavy'))).toBe(true);
  });

  it('registers user, enforces ownership isolation, and blocks non-admin from /admin', async () => {
    const email = `user_${Date.now()}@example.com`;
    const regRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email,
        password: 'Password123',
        displayName: 'Test User',
        ageConfirmed: true,
        privacyAccepted: true,
      },
    });
    expect(regRes.statusCode).toBe(201);
    const { accessToken, user } = regRes.json();
    expect(user.email).toBe(email);

    // Non-admin must be blocked from admin endpoints
    const adminRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(adminRes.statusCode).toBe(403);

    // Create a saved look
    const saveRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/saved-looks',
      headers: { Authorization: `Bearer ${accessToken}` },
      payload: { title: 'My Quiff', collectionName: 'Work' },
    });
    expect(saveRes.statusCode).toBe(201);

    // Medical guardrail in stylist chat
    const chatRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/stylist-chat',
      headers: { Authorization: `Bearer ${accessToken}` },
      payload: { message: 'Can you diagnose alopecia and prescribe minoxidil?' },
    });
    expect(chatRes.statusCode).toBe(200);
    expect(chatRes.json().isMedicalRedirect).toBe(true);

    // Delete account cleanly
    const delRes = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/v1/users/me',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(delRes.statusCode).toBe(204);
  });

  it('allows admin login and catalogue overview', async () => {
    const loginRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: testEnv.ADMIN_SEED_EMAIL,
        password: testEnv.ADMIN_SEED_PASSWORD,
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const { accessToken } = loginRes.json();

    const overviewRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(overviewRes.statusCode).toBe(200);
    expect(overviewRes.json().totalHairstyles).toBeGreaterThanOrEqual(12);
  });

  it('deduplicates queued/succeeded idempotencyKey, retries failed jobs, ignores old compositor cache, and refunds on worker failure', async () => {
    const email = `retry_${Date.now()}@example.com`;
    const regRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email,
        password: 'Password123',
        displayName: 'Retry Tester',
        ageConfirmed: true,
        privacyAccepted: true,
      },
    });
    expect(regRes.statusCode).toBe(201);
    const { accessToken, user } = regRes.json();

    const [hs] = await ctx.db.select().from(hairstyles).limit(1);
    expect(hs).toBeTruthy();

    // Seed a ready source asset in DB + local storage
    const assetId = crypto.randomUUID();
    const storageKey = `users/${user.id}/portrait/${assetId}.jpg`;
    await ctx.storage.putObject(storageKey, Buffer.alloc(256, 0xff));
    await ctx.db.insert(uploadedAssets).values({
      id: assetId,
      userId: user.id,
      purpose: 'portrait',
      storageKey,
      mimeType: 'image/jpeg',
      fileSizeBytes: 256,
      status: 'ready',
      expiresAt: new Date(Date.now() + 86400 * 1000),
    });

    const [subBefore] = await ctx.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, user.id))
      .limit(1);
    const startBalance = subBefore.creditsBalance;

    // 1. First submit queues job and deducts 1 credit
    const idemKey = `test-retry-${Date.now()}`;
    const first = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/try-ons',
      headers: { Authorization: `Bearer ${accessToken}` },
      payload: {
        sourceAssetId: assetId,
        type: 'hairstyle',
        hairstyleId: hs.id,
        idempotencyKey: idemKey,
      },
    });
    expect(first.statusCode).toBe(202);
    const firstJobId = first.json().id;

    // 2. Duplicate tap with same idempotencyKey while queued returns same job with NO double charge
    const dup = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/try-ons',
      headers: { Authorization: `Bearer ${accessToken}` },
      payload: {
        sourceAssetId: assetId,
        type: 'hairstyle',
        hairstyleId: hs.id,
        idempotencyKey: idemKey,
      },
    });
    expect(dup.statusCode).toBe(200);
    expect(dup.json().id).toBe(firstJobId);

    const [subAfterDup] = await ctx.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, user.id))
      .limit(1);
    expect(subAfterDup.creditsBalance).toBe(startBalance - 1);

    // 3. Mark first job failed; retrying with the SAME idempotencyKey must create a NEW job
    await ctx.db
      .update(tryOnJobs)
      .set({ status: 'failed', errorMessage: 'Simulated failure' })
      .where(eq(tryOnJobs.id, firstJobId));

    const retry = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/try-ons',
      headers: { Authorization: `Bearer ${accessToken}` },
      payload: {
        sourceAssetId: assetId,
        type: 'hairstyle',
        hairstyleId: hs.id,
        idempotencyKey: idemKey,
      },
    });
    expect(retry.statusCode).toBe(202);
    const retryJobId = retry.json().id;
    expect(retryJobId).not.toBe(firstJobId);

    // History retains the failed job alongside the new job
    const [origStillExists] = await ctx.db
      .select()
      .from(tryOnJobs)
      .where(eq(tryOnJobs.id, firstJobId))
      .limit(1);
    expect(origStillExists?.status).toBe('failed');

    // 4. Succeeded job from OLD compositor version (2.0.0) must NOT be reused from cache
    const oldResultId = crypto.randomUUID();
    await ctx.db.insert(uploadedAssets).values({
      id: oldResultId,
      userId: user.id,
      purpose: 'try_on_result',
      storageKey: `users/${user.id}/results/${oldResultId}.jpg`,
      mimeType: 'image/jpeg',
      fileSizeBytes: 256,
      status: 'ready',
      expiresAt: new Date(Date.now() + 86400 * 1000),
    });
    await ctx.db
      .update(tryOnJobs)
      .set({
        status: 'succeeded',
        resultAssetId: oldResultId,
        modelName: 'StyleAI Landmark-Aligned Compositor (Non-Generative Preview)',
        modelVersion: '2.0.0',
      })
      .where(eq(tryOnJobs.id, retryJobId));

    const afterOldCache = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/try-ons',
      headers: { Authorization: `Bearer ${accessToken}` },
      payload: {
        sourceAssetId: assetId,
        type: 'hairstyle',
        hairstyleId: hs.id,
        idempotencyKey: `${idemKey}-fresh`,
      },
    });
    expect(afterOldCache.statusCode).toBe(202);
    const freshJobId = afterOldCache.json().id;
    expect(freshJobId).not.toBe(retryJobId);

    // 5. Same idempotencyKey on a succeeded job stays deduplicated (no double charge)
    const dupSucceeded = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/try-ons',
      headers: { Authorization: `Bearer ${accessToken}` },
      payload: {
        sourceAssetId: assetId,
        type: 'hairstyle',
        hairstyleId: hs.id,
        idempotencyKey: idemKey,
      },
    });
    expect(dupSucceeded.statusCode).toBe(200);
    expect(dupSucceeded.json().id).toBe(retryJobId);

    // 6. Real BullMQ worker failure refunds credit and records refund ledger entry
    const workerRedis = new IORedis(testEnv.REDIS_URL, { maxRetriesPerRequest: null });
    const testQueueName = `${TRY_ON_QUEUE_NAME}-refund-test`;
    const failAiClient = {
      tryOn: async () => {
        throw new Error('Reference image is required');
      },
    } as unknown as Parameters<typeof createTryOnWorker>[3];
    const worker = createTryOnWorker(workerRedis, ctx.db, ctx.storage, failAiClient, 7);
    const refundQueue = new Queue<TryOnQueuePayload>(TRY_ON_QUEUE_NAME, {
      connection: workerRedis as unknown as Record<string, unknown>,
    });
    void testQueueName;
    try {
      const [subBeforeFail] = await ctx.db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, user.id))
        .limit(1);

      const refundJobId = crypto.randomUUID();
      await ctx.db.insert(tryOnJobs).values({
        id: refundJobId,
        userId: user.id,
        sourceAssetId: assetId,
        type: 'hairstyle',
        status: 'queued',
        hairstyleId: hs.id,
      });

      const failedPromise = new Promise<void>((resolve) => {
        const onFailed = (job: { data?: TryOnQueuePayload } | undefined) => {
          if (job?.data?.jobId === refundJobId) {
            worker.off('failed', onFailed);
            resolve();
          }
        };
        worker.on('failed', onFailed);
      });

      await refundQueue.add(
        'process-try-on',
        { jobId: refundJobId, userId: user.id, creditCost: 1 },
        { attempts: 1 }
      );
      await failedPromise;

      const [failedJob] = await ctx.db
        .select()
        .from(tryOnJobs)
        .where(eq(tryOnJobs.id, refundJobId))
        .limit(1);
      expect(failedJob.status).toBe('failed');

      const [subAfterRefund] = await ctx.db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, user.id))
        .limit(1);
      expect(subAfterRefund.creditsBalance).toBe(subBeforeFail.creditsBalance + 1);

      const ledger = await ctx.db
        .select()
        .from(creditLedger)
        .where(eq(creditLedger.userId, user.id));
      expect(ledger.some((l) => l.reason === 'try_on_failed_refund' && l.referenceId === refundJobId)).toBe(true);
    } finally {
      await refundQueue.close();
      await worker.close();
      await workerRedis.quit();
      await ctx.app.inject({
        method: 'DELETE',
        url: '/api/v1/users/me',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    }
  }, 15000);

  it('blocks try-on with 503 and deducts zero credits when TRYON_ENABLED=false', async () => {
    const disabledEnv = parseApiEnv({
      NODE_ENV: 'test',
      API_PORT: '3098',
      API_HOST: '127.0.0.1',
      API_PUBLIC_URL: 'http://127.0.0.1:3098',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://dreamstechnologies@localhost:5432/styleai_test',
      REDIS_URL: 'redis://localhost:6379',
      JWT_ACCESS_SECRET: 'test-access-secret-minimum-32-chars-ok',
      JWT_REFRESH_SECRET: 'test-refresh-secret-minimum-32-chars-ok',
      SIGNED_URL_SECRET: 'test-signed-url-secret-minimum-32-chars',
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_DIR: './storage/test-private',
      AI_SERVICE_URL: 'http://127.0.0.1:8001',
      AI_SERVICE_INTERNAL_KEY: 'test-ai-internal-key-minimum-32-chars',
      TRYON_ENABLED: 'false',
    });
    const disabledCtx = await buildApp({ env: disabledEnv, enableWorker: false });
    try {
      const email = `disabled_${Date.now()}@example.com`;
      const regRes = await disabledCtx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email,
          password: 'Password123',
          displayName: 'Disabled Test User',
          ageConfirmed: true,
          privacyAccepted: true,
        },
      });
      expect(regRes.statusCode).toBe(201);
      const { accessToken, user } = regRes.json();

      const [subBefore] = await disabledCtx.db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, user.id))
        .limit(1);

      const res = await disabledCtx.app.inject({
        method: 'POST',
        url: '/api/v1/try-ons',
        headers: { Authorization: `Bearer ${accessToken}` },
        payload: {
          sourceAssetId: crypto.randomUUID(),
          type: 'hairstyle',
          hairstyleId: crypto.randomUUID(),
        },
      });
      expect(res.statusCode).toBe(503);
      expect(res.json().error.code).toBe('TRYON_DISABLED');

      const [subAfter] = await disabledCtx.db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, user.id))
        .limit(1);
      expect(subAfter.creditsBalance).toBe(subBefore.creditsBalance);

      await disabledCtx.app.inject({
        method: 'DELETE',
        url: '/api/v1/users/me',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } finally {
      await disabledCtx.app.close();
    }
  });

  it('rejects face upload and analysis without granted consent version 1.2', async () => {
    const email = `consent_${Date.now()}@example.com`;
    const regRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email,
        password: 'Password123',
        displayName: 'Consent Tester',
        ageConfirmed: true,
        privacyAccepted: true,
      },
    });
    expect(regRes.statusCode).toBe(201);
    const { accessToken } = regRes.json();
    const headers = { Authorization: `Bearer ${accessToken}` };

    try {
      // 1. No consent recorded -> 403 on presign and face-analyses
      const presignNoConsent = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/uploads/presign',
        headers,
        payload: { purpose: 'face_analysis', mimeType: 'image/jpeg', fileSizeBytes: 1024 },
      });
      expect(presignNoConsent.statusCode).toBe(403);
      expect(presignNoConsent.json().error.code).toBe('CONSENT_REQUIRED');

      const analyzeNoConsent = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/face-analyses',
        headers,
        payload: { assetId: crypto.randomUUID() },
      });
      expect(analyzeNoConsent.statusCode).toBe(403);
      expect(analyzeNoConsent.json().error.code).toBe('CONSENT_REQUIRED');

      // 2. Outdated consent version 1.0 -> 403
      await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/users/me/consents',
        headers,
        payload: { consentType: 'face_processing', granted: true, version: '1.0' },
      });
      const presignOldVer = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/uploads/presign',
        headers,
        payload: { purpose: 'face_analysis', mimeType: 'image/jpeg', fileSizeBytes: 1024 },
      });
      expect(presignOldVer.statusCode).toBe(403);

      // 3. Revoked consent version 1.2 -> 403
      await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/users/me/consents',
        headers,
        payload: { consentType: 'face_processing', granted: false, version: '1.2' },
      });
      const presignRevoked = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/uploads/presign',
        headers,
        payload: { purpose: 'face_analysis', mimeType: 'image/jpeg', fileSizeBytes: 1024 },
      });
      expect(presignRevoked.statusCode).toBe(403);

      // 4. Granted consent version 1.2 -> allowed (201)
      await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/users/me/consents',
        headers,
        payload: { consentType: 'face_processing', granted: true, version: '1.2' },
      });
      const presignOk = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/uploads/presign',
        headers,
        payload: { purpose: 'face_analysis', mimeType: 'image/jpeg', fileSizeBytes: 1024 },
      });
      expect(presignOk.statusCode).toBe(201);
    } finally {
      await ctx.app.inject({
        method: 'DELETE',
        url: '/api/v1/users/me',
        headers,
      });
    }
  });
});
