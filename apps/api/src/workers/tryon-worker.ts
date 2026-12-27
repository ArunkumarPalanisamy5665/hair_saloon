import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { Job, Queue, Worker } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import IORedis from 'ioredis';
import { AppDb } from '../db';
import { creditLedger, hairstyles, subscriptions, tryOnJobs, uploadedAssets } from '../db/schema';
import { AiServiceClient } from '../services/ai-client';
import { StorageService } from '../services/storage';

export interface TryOnQueuePayload {
  jobId: string;
  userId: string;
  creditCost: number;
  useAiProvider?: boolean;
}

export const TRY_ON_QUEUE_NAME = 'styleai-tryon-jobs';

const referenceImageCache = new Map<string, { buffer: Buffer; expiresAt: number }>();

async function fetchReferenceImageBuffer(url: string | null | undefined): Promise<Buffer | null> {
  if (!url) return null;
  const localMatch = url.match(/\/api\/v1\/assets\/hairstyles\/([a-z0-9-]+\.(?:png|jpg|jpeg|webp))$/i);
  if (localMatch) {
    try {
      const localPath = path.resolve(process.cwd(), 'public', 'hairstyles', localMatch[1]);
      return await fs.readFile(localPath);
    } catch {
      // fall through to HTTP fetch if needed
    }
  }
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return null;
  }
  const cached = referenceImageCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.buffer;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength < 1024 || arrayBuf.byteLength > 8 * 1024 * 1024) return null;
    const buf = Buffer.from(arrayBuf);
    referenceImageCache.set(url, { buffer: buf, expiresAt: Date.now() + 30 * 60 * 1000 });
    return buf;
  } catch {
    return null;
  }
}

export function createTryOnQueue(redisConnection: IORedis) {
  return new Queue<TryOnQueuePayload>(TRY_ON_QUEUE_NAME, {
    connection: redisConnection as unknown as Record<string, unknown>,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 200,
      removeOnFail: 200,
    },
  });
}

export function createTryOnWorker(
  redisConnection: IORedis,
  db: AppDb,
  storage: StorageService,
  aiClient: AiServiceClient,
  retentionDays: number
) {
  return new Worker<TryOnQueuePayload>(
    TRY_ON_QUEUE_NAME,
    async (bullJob: Job<TryOnQueuePayload>) => {
      const { jobId, userId, creditCost, useAiProvider } = bullJob.data;
      const [job] = await db.select().from(tryOnJobs).where(eq(tryOnJobs.id, jobId)).limit(1);
      if (!job) return;

      await db
        .update(tryOnJobs)
        .set({ status: 'validating', updatedAt: new Date() })
        .where(eq(tryOnJobs.id, jobId));

      try {
        const [sourceAsset] = await db
          .select()
          .from(uploadedAssets)
          .where(eq(uploadedAssets.id, job.sourceAssetId))
          .limit(1);

        if (!sourceAsset || sourceAsset.status === 'deleted') {
          throw new Error('Source image is no longer available');
        }

        const sourceBuffer = await storage.getObject(sourceAsset.storageKey);

        let hairstyleSlug: string | null = null;
        let hairstyleName: string | null = null;
        let hairstyleDescription: string | null = null;
        let referenceImageBuffer: Buffer | null = null;
        if (job.referenceAssetId && (job.type === 'hairstyle' || job.type === 'combined')) {
          const [refAsset] = await db
            .select()
            .from(uploadedAssets)
            .where(eq(uploadedAssets.id, job.referenceAssetId))
            .limit(1);
          if (!refAsset || refAsset.status === 'deleted') {
            throw new Error('Reference hairstyle image is no longer available');
          }
          referenceImageBuffer = await storage.getObject(refAsset.storageKey);
          hairstyleSlug = 'custom-reference';
          hairstyleName = 'Custom Reference Style';
          hairstyleDescription = 'User-uploaded reference hairstyle';
        } else if (job.hairstyleId) {
          const [hs] = await db
            .select()
            .from(hairstyles)
            .where(eq(hairstyles.id, job.hairstyleId))
            .limit(1);
          hairstyleSlug = hs?.slug ?? null;
          hairstyleName = hs?.name ?? null;
          hairstyleDescription = hs?.description ?? null;
          if (job.type === 'hairstyle' || job.type === 'combined') {
            if (!hs) {
              throw new Error('Selected hairstyle was not found in the catalogue');
            }
            referenceImageBuffer = await fetchReferenceImageBuffer(hs.referenceImageUrl);
          }
        }

        await db
          .update(tryOnJobs)
          .set({ status: 'processing', updatedAt: new Date() })
          .where(eq(tryOnJobs.id, jobId));

        const aiResult = await aiClient.tryOn({
          imageBuffer: sourceBuffer,
          tryOnType: job.type,
          hairstyleSlug,
          hairstyleName,
          hairstyleDescription,
          referenceImageBuffer,
          hairColourHex: job.hairColourHex,
          colourIntensity: job.colourIntensity ?? 0.65,
          beardStyleSlug: job.beardStyleSlug,
          useAiProvider,
        });

        const resultBuffer = Buffer.from(aiResult.result_image_base64, 'base64');
        const resultAssetId = crypto.randomUUID();
        const storageKey = `users/${userId}/results/${resultAssetId}.jpg`;
        await storage.putObject(storageKey, resultBuffer);

        const expiresAt = new Date(Date.now() + retentionDays * 86400 * 1000);
        await db.insert(uploadedAssets).values({
          id: resultAssetId,
          userId,
          purpose: 'try_on_result',
          storageKey,
          mimeType: 'image/jpeg',
          fileSizeBytes: resultBuffer.length,
          status: 'ready',
          expiresAt,
        });

        await db
          .update(tryOnJobs)
          .set({
            status: 'succeeded',
            resultAssetId,
            modelName: aiResult.model_name,
            modelVersion: aiResult.model_version,
            processingMs: aiResult.processing_ms,
            aiLabel: aiResult.ai_label,
            errorMessage: null,
            updatedAt: new Date(),
          })
          .where(eq(tryOnJobs.id, jobId));
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'AI processing failed';
        const isLastAttempt = bullJob.attemptsMade + 1 >= (bullJob.opts.attempts ?? 1);

        if (isLastAttempt) {
          await db.transaction(async (tx) => {
            await tx
              .update(tryOnJobs)
              .set({
                status: 'failed',
                errorMessage: message,
                updatedAt: new Date(),
              })
              .where(eq(tryOnJobs.id, jobId));

            if (creditCost > 0) {
              await tx
                .update(subscriptions)
                .set({
                  creditsBalance: sql`${subscriptions.creditsBalance} + ${creditCost}`,
                  updatedAt: new Date(),
                })
                .where(eq(subscriptions.userId, userId));

              await tx.insert(creditLedger).values({
                userId,
                delta: creditCost,
                reason: 'try_on_failed_refund',
                referenceId: jobId,
              });
            }
          });
        }
        throw err;
      }
    },
    { connection: redisConnection as unknown as Record<string, unknown>, concurrency: 2 }
  );
}
