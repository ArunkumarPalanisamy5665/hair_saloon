import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { FastifyInstance } from 'fastify';
import { Queue } from 'bullmq';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import {
  CompleteUploadRequestSchema,
  FaceAnalysisCreateSchema,
  PresignUploadRequestSchema,
  TryOnCreateRequestSchema,
} from '@styleai/shared-types';
import { CREDIT_COSTS } from '@styleai/config';
import { AppDb } from '../db';
import {
  consents,
  creditLedger,
  faceAnalyses,
  subscriptions,
  tryOnJobs,
  uploadedAssets,
} from '../db/schema';
import { createAuthHooks } from '../middleware/auth';
import { AiServiceClient } from '../services/ai-client';
import { AuthService } from '../services/auth';
import { StorageService } from '../services/storage';
import { TryOnQueuePayload } from '../workers/tryon-worker';

export const HAIR_COLOUR_PRESETS = [
  { id: 'espresso-brown', name: 'Espresso Brown', hex: '#3B2820', category: 'natural', disclaimer: 'Screen colour and real dye outcomes can differ.' },
  { id: 'chestnut-warm', name: 'Warm Chestnut', hex: '#6F3E28', category: 'warm', disclaimer: 'Screen colour and real dye outcomes can differ.' },
  { id: 'honey-blonde', name: 'Honey Blonde', hex: '#C69A58', category: 'warm', disclaimer: 'Screen colour and real dye outcomes can differ.' },
  { id: 'ash-blonde', name: 'Ash Blonde', hex: '#B8AD9E', category: 'cool', disclaimer: 'Screen colour and real dye outcomes can differ.' },
  { id: 'copper-auburn', name: 'Copper Auburn', hex: '#9E3E22', category: 'warm', disclaimer: 'Screen colour and real dye outcomes can differ.' },
  { id: 'jet-black', name: 'Soft Jet Black', hex: '#18181A', category: 'natural', disclaimer: 'Screen colour and real dye outcomes can differ.' },
  { id: 'burgundy-plum', name: 'Burgundy Plum', hex: '#5D1E32', category: 'vivid', disclaimer: 'Screen colour and real dye outcomes can differ.' },
  { id: 'silver-slate', name: 'Silver Slate', hex: '#8E939C', category: 'cool', disclaimer: 'Screen colour and real dye outcomes can differ.' },
];

export const BEARD_STYLES = [
  { slug: 'clean-shaven', name: 'Clean Shaven', description: 'Smooth, clean jawline finish.', category: 'clean', maintenance: 'high' },
  { slug: 'designer-stubble', name: 'Designer Stubble', description: 'Even 2–3mm shadow framing the jaw.', category: 'stubble', maintenance: 'low' },
  { slug: 'short-boxed-beard', name: 'Short Boxed Beard', description: 'Neat cheek lines and tapered jaw definition.', category: 'short', maintenance: 'medium' },
  { slug: 'full-groomed-beard', name: 'Full Groomed Beard', description: 'Full natural volume with balanced chin contour.', category: 'full', maintenance: 'high' },
  { slug: 'classic-goatee', name: 'Classic Goatee', description: 'Focused chin and moustache framing.', category: 'goatee', maintenance: 'medium' },
  { slug: 'tailored-moustache', name: 'Tailored Moustache', description: 'Defined upper-lip silhouette.', category: 'moustache', maintenance: 'low' },
];

const REQUIRED_FACE_CONSENT_VERSION = '1.2';

async function hasFaceConsentV12(db: AppDb, userId: string): Promise<boolean> {
  const [faceConsent] = await db
    .select()
    .from(consents)
    .where(and(eq(consents.userId, userId), eq(consents.consentType, 'face_processing')))
    .orderBy(desc(consents.createdAt))
    .limit(1);

  return !!faceConsent && faceConsent.granted && faceConsent.version === REQUIRED_FACE_CONSENT_VERSION;
}

export function registerMediaAndAiRoutes(
  app: FastifyInstance,
  db: AppDb,
  authService: AuthService,
  storage: StorageService,
  aiClient: AiServiceClient,
  tryOnQueue: Queue<TryOnQueuePayload>,
  retentionDays: number,
  tryOnEnabled = false
) {
  const { requireAuth } = createAuthHooks(authService);

  app.get('/api/v1/assets/hairstyles/:filename', async (request, reply) => {
    const { filename } = request.params as { filename: string };
    if (!/^[a-z0-9-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
      return reply.status(400).send({ error: { code: 'INVALID_FILENAME', message: 'Invalid hairstyle asset name' } });
    }
    const assetPath = path.resolve(process.cwd(), 'public', 'hairstyles', filename);
    try {
      const data = await fs.readFile(assetPath);
      const ext = path.extname(filename).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return reply.header('Cache-Control', 'public, max-age=86400').type(mime).send(data);
    } catch {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Hairstyle image not found' } });
    }
  });

  app.post('/api/v1/uploads/presign', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = PresignUploadRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid upload request', details: parsed.error.flatten() } });
    }

    const userId = request.authUser!.id;
    if (parsed.data.purpose === 'face_analysis' && !(await hasFaceConsentV12(db, userId))) {
      return reply.status(403).send({
        error: {
          code: 'CONSENT_REQUIRED',
          message: `Face processing consent (version ${REQUIRED_FACE_CONSENT_VERSION}) is required before uploading a photo`,
        },
      });
    }

    const assetId = crypto.randomUUID();
    const ext = parsed.data.mimeType === 'image/png' ? 'png' : parsed.data.mimeType === 'image/webp' ? 'webp' : 'jpg';
    const storageKey = `users/${userId}/${parsed.data.purpose}/${assetId}.${ext}`;
    const expiresAt = new Date(Date.now() + retentionDays * 86400 * 1000);

    await db.insert(uploadedAssets).values({
      id: assetId,
      userId,
      purpose: parsed.data.purpose,
      storageKey,
      mimeType: parsed.data.mimeType,
      fileSizeBytes: parsed.data.fileSizeBytes,
      status: 'pending',
      expiresAt,
    });

    return reply.status(201).send({
      assetId,
      uploadUrl: `/api/v1/uploads/${assetId}/content`,
      method: 'PUT',
      expiresAt: expiresAt.toISOString(),
    });
  });

  app.put('/api/v1/uploads/:id/content', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.id;
    const [asset] = await db
      .select()
      .from(uploadedAssets)
      .where(and(eq(uploadedAssets.id, id), eq(uploadedAssets.userId, userId)))
      .limit(1);

    if (!asset || asset.status === 'deleted') {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Upload asset not found' } });
    }
    if (asset.purpose === 'face_analysis' && !(await hasFaceConsentV12(db, userId))) {
      return reply.status(403).send({
        error: {
          code: 'CONSENT_REQUIRED',
          message: `Face processing consent (version ${REQUIRED_FACE_CONSENT_VERSION}) is required before uploading a photo`,
        },
      });
    }

    let fileBuffer: Buffer | null = null;
    if (request.isMultipart()) {
      const part = await request.file();
      if (part) {
        fileBuffer = await part.toBuffer();
      }
    } else if (Buffer.isBuffer(request.body)) {
      fileBuffer = request.body;
    } else if (request.body && typeof (request.body as { base64?: string }).base64 === 'string') {
      const raw = (request.body as { base64: string }).base64;
      fileBuffer = Buffer.from(raw.includes(',') ? raw.split(',')[1] : raw, 'base64');
    }

    if (!fileBuffer || fileBuffer.length < 100) {
      return reply.status(400).send({ error: { code: 'INVALID_FILE', message: 'Empty or invalid image payload' } });
    }
    if (fileBuffer.length > 10 * 1024 * 1024) {
      return reply.status(413).send({ error: { code: 'FILE_TOO_LARGE', message: 'Max upload size is 10MB' } });
    }

    await storage.putObject(asset.storageKey, fileBuffer);
    await db
      .update(uploadedAssets)
      .set({ status: 'ready', fileSizeBytes: fileBuffer.length })
      .where(eq(uploadedAssets.id, id));

    return reply.send({ assetId: id, status: 'ready', fileSizeBytes: fileBuffer.length });
  });

  app.post('/api/v1/uploads/complete', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = CompleteUploadRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid assetId' } });
    }
    const [asset] = await db
      .select()
      .from(uploadedAssets)
      .where(and(eq(uploadedAssets.id, parsed.data.assetId), eq(uploadedAssets.userId, request.authUser!.id)))
      .limit(1);

    if (!asset) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Asset not found' } });

    return reply.send({
      assetId: asset.id,
      status: asset.status,
      signedUrl: storage.createSignedDownloadUrl(asset.id, request.authUser!.id),
    });
  });

  app.get('/api/v1/uploads/:id/file', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { uid, exp, sig } = request.query as { uid?: string; exp?: string; sig?: string };
    if (!uid || !exp || !sig || !storage.verifySignedDownload(id, uid, Number(exp), sig)) {
      return reply.status(403).send({ error: { code: 'FORBIDDEN', message: 'Invalid or expired signed URL' } });
    }

    const [asset] = await db
      .select()
      .from(uploadedAssets)
      .where(and(eq(uploadedAssets.id, id), eq(uploadedAssets.userId, uid)))
      .limit(1);

    if (!asset || asset.status === 'deleted') {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'File not found' } });
    }

    const buf = await storage.getObject(asset.storageKey);
    return reply.type(asset.mimeType).send(buf);
  });

  app.delete('/api/v1/uploads/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const [asset] = await db
      .select()
      .from(uploadedAssets)
      .where(and(eq(uploadedAssets.id, id), eq(uploadedAssets.userId, request.authUser!.id)))
      .limit(1);

    if (!asset) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Asset not found' } });
    await storage.deleteObject(asset.storageKey);
    await db.update(uploadedAssets).set({ status: 'deleted' }).where(eq(uploadedAssets.id, id));
    return reply.status(204).send();
  });

  app.post('/api/v1/face-analyses', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = FaceAnalysisCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid assetId' } });
    }

    const userId = request.authUser!.id;
    if (!(await hasFaceConsentV12(db, userId))) {
      return reply.status(403).send({
        error: {
          code: 'CONSENT_REQUIRED',
          message: `Face processing consent (version ${REQUIRED_FACE_CONSENT_VERSION}) is required to analyse photos`,
        },
      });
    }

    const [asset] = await db
      .select()
      .from(uploadedAssets)
      .where(and(eq(uploadedAssets.id, parsed.data.assetId), eq(uploadedAssets.userId, userId)))
      .limit(1);

    if (!asset || asset.status !== 'ready') {
      return reply.status(404).send({ error: { code: 'ASSET_NOT_READY', message: 'Uploaded image is not ready' } });
    }

    const buffer = await storage.getObject(asset.storageKey);
    const aiOut = await aiClient.analyzeFace(buffer);

    const [created] = await db
      .insert(faceAnalyses)
      .values({
        userId,
        assetId: asset.id,
        faceShape: aiOut.face_shape,
        qualityStatus: aiOut.quality_status,
        uncertaintyNote: aiOut.uncertainty_note,
        explanation: aiOut.explanation,
        proportions: aiOut.proportions
          ? {
              faceLengthPx: aiOut.proportions.face_length_px,
              foreheadWidthPx: aiOut.proportions.forehead_width_px,
              cheekboneWidthPx: aiOut.proportions.cheekbone_width_px,
              jawWidthPx: aiOut.proportions.jaw_width_px,
              lengthToWidthRatio: aiOut.proportions.length_to_width_ratio,
              foreheadToJawRatio: aiOut.proportions.forehead_to_jaw_ratio,
              cheekboneToJawRatio: aiOut.proportions.cheekbone_to_jaw_ratio,
            }
          : null,
        qualityReport: {
          passed: aiOut.quality_report.passed,
          faceCount: aiOut.quality_report.face_count,
          blurScore: aiOut.quality_report.blur_score,
          brightnessScore: aiOut.quality_report.brightness_score,
          faceAreaRatio: aiOut.quality_report.face_area_ratio,
          yawDegrees: aiOut.quality_report.yaw_degrees,
          pitchDegrees: aiOut.quality_report.pitch_degrees,
          rollDegrees: aiOut.quality_report.roll_degrees,
          issues: aiOut.quality_report.issues,
          guidance: aiOut.quality_report.guidance,
        },
        modelVersion: aiOut.model_version,
      })
      .returning();

    return reply.status(201).send({
      id: created.id,
      assetId: created.assetId,
      faceShape: created.faceShape,
      qualityStatus: created.qualityStatus,
      uncertaintyNote: created.uncertaintyNote,
      explanation: created.explanation,
      proportions: created.proportions,
      qualityReport: created.qualityReport,
      modelVersion: created.modelVersion,
      createdAt: created.createdAt.toISOString(),
    });
  });

  app.get('/api/v1/face-analyses', { preHandler: [requireAuth] }, async (request, reply) => {
    const rows = await db
      .select()
      .from(faceAnalyses)
      .where(eq(faceAnalyses.userId, request.authUser!.id))
      .orderBy(desc(faceAnalyses.createdAt))
      .limit(20);
    return reply.send({ items: rows });
  });

  app.get('/api/v1/face-analyses/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const [row] = await db
      .select()
      .from(faceAnalyses)
      .where(and(eq(faceAnalyses.id, id), eq(faceAnalyses.userId, request.authUser!.id)))
      .limit(1);
    if (!row) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Face analysis not found' } });
    return reply.send(row);
  });

  app.get('/api/v1/try-ons/presets/colours', async (_req, reply) => {
    return reply.send({ items: HAIR_COLOUR_PRESETS });
  });

  app.get('/api/v1/try-ons/presets/beards', async (_req, reply) => {
    return reply.send({ items: BEARD_STYLES });
  });

  app.post('/api/v1/try-ons', { preHandler: [requireAuth] }, async (request, reply) => {
    if (!tryOnEnabled) {
      return reply.status(503).send({
        error: {
          code: 'TRYON_DISABLED',
          message: 'Virtual try-on is coming soon. No credits were deducted.',
        },
      });
    }

    const parsed = TryOnCreateRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid try-on request', details: parsed.error.flatten() } });
    }

    const userId = request.authUser!.id;
    const data = parsed.data;

    if (data.idempotencyKey) {
      const [existing] = await db
        .select()
        .from(tryOnJobs)
        .where(
          and(
            eq(tryOnJobs.userId, userId),
            eq(tryOnJobs.idempotencyKey, data.idempotencyKey),
            ne(tryOnJobs.status, 'failed')
          )
        )
        .orderBy(desc(tryOnJobs.createdAt))
        .limit(1);
      if (existing) {
        return reply.send({
          ...existing,
          sourceImageUrl: storage.createSignedDownloadUrl(existing.sourceAssetId, userId),
          resultImageUrl: existing.resultAssetId
            ? storage.createSignedDownloadUrl(existing.resultAssetId, userId)
            : null,
        });
      }
    }

    // Reuse existing succeeded hairstyle preview for the same portrait + style (instant & free),
    // excluding custom reference uploads, explicit provider toggles, and cached outputs generated by older local compositor versions.
    if (data.type === 'hairstyle' && data.hairstyleId && !data.referenceAssetId && data.useAiProvider === undefined) {
      const [cachedJob] = await db
        .select()
        .from(tryOnJobs)
        .where(
          and(
            eq(tryOnJobs.userId, userId),
            eq(tryOnJobs.sourceAssetId, data.sourceAssetId),
            eq(tryOnJobs.type, 'hairstyle'),
            eq(tryOnJobs.hairstyleId, data.hairstyleId),
            eq(tryOnJobs.status, 'succeeded')
          )
        )
        .orderBy(desc(tryOnJobs.createdAt))
        .limit(1);

      const isOldCompositorResult =
        cachedJob &&
        (cachedJob.modelName === 'StyleAI Landmark-Aligned Hairstyle & Beard Compositor' ||
          (cachedJob.modelName === 'StyleAI Landmark-Aligned Compositor (Non-Generative Preview)' &&
            cachedJob.modelVersion !== '2.1.0'));

      if (cachedJob && cachedJob.resultAssetId && !isOldCompositorResult) {
        return reply.send({
          ...cachedJob,
          cached: true,
          creditCost: 0,
          sourceImageUrl: storage.createSignedDownloadUrl(cachedJob.sourceAssetId, userId),
          resultImageUrl: storage.createSignedDownloadUrl(cachedJob.resultAssetId, userId),
        });
      }
    }

    const [sourceAsset] = await db
      .select()
      .from(uploadedAssets)
      .where(and(eq(uploadedAssets.id, data.sourceAssetId), eq(uploadedAssets.userId, userId)))
      .limit(1);

    if (!sourceAsset || sourceAsset.status !== 'ready') {
      return reply.status(404).send({ error: { code: 'SOURCE_NOT_READY', message: 'Source image is not ready' } });
    }

    if (data.referenceAssetId) {
      const [refAsset] = await db
        .select()
        .from(uploadedAssets)
        .where(and(eq(uploadedAssets.id, data.referenceAssetId), eq(uploadedAssets.userId, userId)))
        .limit(1);
      if (!refAsset || refAsset.status !== 'ready') {
        return reply.status(404).send({
          error: { code: 'REFERENCE_NOT_READY', message: 'Reference hairstyle image is not ready' },
        });
      }
    }

    const creditCost =
      data.type === 'combined'
        ? CREDIT_COSTS.combined_try_on
        : data.type === 'hair_colour'
          ? CREDIT_COSTS.hair_colour
          : data.type === 'beard'
            ? CREDIT_COSTS.beard_try_on
            : CREDIT_COSTS.hairstyle_try_on;

    const job = await db.transaction(async (tx) => {
      const [sub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, userId))
        .limit(1);

      if (!sub || sub.creditsBalance < creditCost) {
        return null;
      }

      await tx
        .update(subscriptions)
        .set({
          creditsBalance: sql`${subscriptions.creditsBalance} - ${creditCost}`,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.userId, userId));

      const [created] = await tx
        .insert(tryOnJobs)
        .values({
          userId,
          sourceAssetId: data.sourceAssetId,
          referenceAssetId: data.referenceAssetId ?? null,
          type: data.type,
          status: 'queued',
          hairstyleId: data.hairstyleId ?? null,
          hairColourHex: data.hairColourHex ?? null,
          colourIntensity: data.colourIntensity,
          beardStyleSlug: data.beardStyleSlug ?? null,
          idempotencyKey: data.idempotencyKey ?? null,
        })
        .returning();

      await tx.insert(creditLedger).values({
        userId,
        delta: -creditCost,
        reason: `try_on_${data.type}`,
        referenceId: created.id,
      });

      return created;
    });

    if (!job) {
      return reply.status(402).send({
        error: { code: 'INSUFFICIENT_CREDITS', message: 'Not enough AI generation credits' },
      });
    }

    await tryOnQueue.add('process-try-on', {
      jobId: job.id,
      userId,
      creditCost,
      useAiProvider: data.useAiProvider,
    });

    return reply.status(202).send({
      ...job,
      sourceImageUrl: storage.createSignedDownloadUrl(job.sourceAssetId, userId),
      resultImageUrl: null,
      creditCost,
    });
  });

  app.get('/api/v1/try-ons', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const rows = await db
      .select()
      .from(tryOnJobs)
      .where(eq(tryOnJobs.userId, userId))
      .orderBy(desc(tryOnJobs.createdAt))
      .limit(30);

    return reply.send({
      items: rows.map((j) => ({
        ...j,
        sourceImageUrl: storage.createSignedDownloadUrl(j.sourceAssetId, userId),
        resultImageUrl: j.resultAssetId ? storage.createSignedDownloadUrl(j.resultAssetId, userId) : null,
      })),
    });
  });

  app.get('/api/v1/try-ons/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.id;
    const [job] = await db
      .select()
      .from(tryOnJobs)
      .where(and(eq(tryOnJobs.id, id), eq(tryOnJobs.userId, userId)))
      .limit(1);

    if (!job) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Try-on job not found' } });

    return reply.send({
      ...job,
      sourceImageUrl: storage.createSignedDownloadUrl(job.sourceAssetId, userId),
      resultImageUrl: job.resultAssetId ? storage.createSignedDownloadUrl(job.resultAssetId, userId) : null,
    });
  });

  app.delete('/api/v1/try-ons/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.id;
    const [job] = await db
      .select()
      .from(tryOnJobs)
      .where(and(eq(tryOnJobs.id, id), eq(tryOnJobs.userId, userId)))
      .limit(1);

    if (!job) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Try-on job not found' } });

    if (job.resultAssetId) {
      const [resAsset] = await db
        .select()
        .from(uploadedAssets)
        .where(eq(uploadedAssets.id, job.resultAssetId))
        .limit(1);
      if (resAsset) {
        await storage.deleteObject(resAsset.storageKey);
        await db.update(uploadedAssets).set({ status: 'deleted' }).where(eq(uploadedAssets.id, resAsset.id));
      }
    }

    await db.delete(tryOnJobs).where(eq(tryOnJobs.id, id));
    return reply.status(204).send();
  });

  app.post('/api/v1/stickers', { preHandler: [requireAuth] }, async (request, reply) => {
    const body = (request.body ?? {}) as {
      imageBase64?: string;
      sourceAssetId?: string;
      borderThickness?: 'none' | 'thin' | 'thick';
      borderColorHex?: string;
      caption?: string;
      outputFormat?: 'png' | 'webp';
    };

    const userId = request.authUser!.id;
    let imageBuffer: Buffer | null = null;

    if (typeof body.imageBase64 === 'string' && body.imageBase64.length > 64) {
      const raw = body.imageBase64.includes(',') ? body.imageBase64.split(',')[1] : body.imageBase64;
      imageBuffer = Buffer.from(raw, 'base64');
    } else if (typeof body.sourceAssetId === 'string') {
      const [asset] = await db
        .select()
        .from(uploadedAssets)
        .where(and(eq(uploadedAssets.id, body.sourceAssetId), eq(uploadedAssets.userId, userId)))
        .limit(1);
      if (!asset || asset.status === 'deleted') {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Source image not found' } });
      }
      imageBuffer = await storage.getObject(asset.storageKey);
    }

    if (!imageBuffer || imageBuffer.length < 100) {
      return reply.status(400).send({
        error: { code: 'INVALID_IMAGE', message: 'Provide a valid image or sourceAssetId' },
      });
    }

    const borderThickness =
      body.borderThickness === 'none' || body.borderThickness === 'thin' || body.borderThickness === 'thick'
        ? body.borderThickness
        : 'thick';
    const borderColorHex =
      typeof body.borderColorHex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.borderColorHex)
        ? body.borderColorHex
        : '#FFFFFF';
    const outputFormat = body.outputFormat === 'webp' ? 'webp' : 'png';

    try {
      const result = await aiClient.createSticker({
        imageBuffer,
        borderThickness,
        borderColorHex,
        caption: typeof body.caption === 'string' ? body.caption.slice(0, 60) : null,
        outputFormat,
      });
      return reply.send({
        stickerImageBase64: result.sticker_image_base64,
        mimeType: result.mime_type,
        width: result.width,
        height: result.height,
        processingMs: result.processing_ms,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sticker creation failed';
      return reply.status(422).send({ error: { code: 'STICKER_FAILED', message: msg } });
    }
  });
}
