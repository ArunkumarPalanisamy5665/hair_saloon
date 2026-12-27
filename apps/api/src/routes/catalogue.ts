import { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import {
  FaceShape,
  HairLength,
  HairTexture,
  Hairstyle,
  MaintenanceLevel,
  Occasion,
  RecommendationFeedbackSchema,
  RecommendationRequestSchema,
  StyleCategory,
} from '@styleai/shared-types';
import { AppDb } from '../db';
import { faceAnalyses, hairstyles, recommendationFeedback, trendCollections } from '../db/schema';
import { createAuthHooks } from '../middleware/auth';
import { AuthService } from '../services/auth';
import { rankHairstyles } from '../services/recommendations';

function toHairstyleDto(row: typeof hairstyles.$inferSelect): Hairstyle {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    length: row.length as HairLength,
    textures: row.textures as HairTexture[],
    maintenance: row.maintenance as MaintenanceLevel,
    occasions: row.occasions as Occasion[],
    compatibleFaceShapes: row.compatibleFaceShapes as FaceShape[],
    stylingEffortMinutes: row.stylingEffortMinutes,
    tags: row.tags,
    styleCategories: (row.styleCategories ?? ['unisex']) as StyleCategory[],
    referenceImageUrl: row.referenceImageUrl,
    imageLicense: row.imageLicense ?? 'Unsplash License',
    imageSource: row.imageSource ?? 'unsplash',
    imageAttribution: row.imageAttribution ?? '',
    stylistNotes: row.stylistNotes,
    isPublished: row.isPublished,
    isSampleCatalogue: row.isSampleCatalogue,
    createdAt: row.createdAt.toISOString(),
  };
}

export function registerCatalogueRoutes(
  app: FastifyInstance,
  db: AppDb,
  authService: AuthService
) {
  const { requireAuth } = createAuthHooks(authService);

  app.get('/api/v1/hairstyles', async (request, reply) => {
    const q = request.query as {
      length?: string;
      maintenance?: string;
      occasion?: string;
      faceShape?: string;
      stylePreference?: string;
      texture?: string;
      search?: string;
      limit?: string;
      offset?: string;
    };
    const limit = Math.min(50, Math.max(1, Number(q.limit ?? 24)));
    const offset = Math.max(0, Number(q.offset ?? 0));

    const all = await db
      .select()
      .from(hairstyles)
      .where(eq(hairstyles.isPublished, true))
      .orderBy(desc(hairstyles.createdAt));

    const filtered = all.filter((item) => {
      if (q.length && item.length !== q.length) return false;
      if (q.maintenance && item.maintenance !== q.maintenance) return false;
      if (q.occasion && !item.occasions.includes(q.occasion)) return false;
      if (q.faceShape && !item.compatibleFaceShapes.includes(q.faceShape)) return false;
      if (q.stylePreference && q.stylePreference !== 'all') {
        const cats = item.styleCategories ?? ['unisex'];
        if (!cats.includes(q.stylePreference) && !cats.includes('unisex')) return false;
      }
      if (q.texture && q.texture !== 'any') {
        if (!item.textures.includes(q.texture) && !item.textures.includes('any')) return false;
      }
      if (q.search) {
        const s = q.search.toLowerCase();
        const hay = `${item.name} ${item.description} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });

    const page = filtered.slice(offset, offset + limit).map(toHairstyleDto);
    return reply.send({ items: page, total: filtered.length, limit, offset });
  });

  app.get('/api/v1/hairstyles/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const [row] = await db.select().from(hairstyles).where(eq(hairstyles.id, id)).limit(1);
    if (!row || !row.isPublished) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Hairstyle not found' } });
    }
    return reply.send(toHairstyleDto(row));
  });

  app.post('/api/v1/recommendations', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = RecommendationRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid recommendation input' } });
    }

    const input = { ...parsed.data };
    if (input.faceAnalysisId && !input.faceShape) {
      const [analysis] = await db
        .select()
        .from(faceAnalyses)
        .where(eq(faceAnalyses.id, input.faceAnalysisId))
        .limit(1);
      if (analysis && analysis.userId === request.authUser!.id) {
        input.faceShape = analysis.faceShape as FaceShape;
      }
    }

    const all = await db.select().from(hairstyles).where(eq(hairstyles.isPublished, true));
    const ranked = rankHairstyles(all.map(toHairstyleDto), input);

    return reply.send({
      items: ranked,
      disclaimer:
        'Recommendations are style suggestions based on proportions and preferences, not objective or guaranteed outcomes.',
    });
  });

  app.post('/api/v1/recommendations/feedback', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = RecommendationFeedbackSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid feedback payload' } });
    }

    const [created] = await db
      .insert(recommendationFeedback)
      .values({
        userId: request.authUser!.id,
        hairstyleId: parsed.data.hairstyleId,
        relevant: parsed.data.relevant,
        reason: parsed.data.reason ?? null,
      })
      .returning();

    return reply.status(201).send({ feedback: created });
  });

  app.get('/api/v1/trends', async (_req, reply) => {
    const cols = await db
      .select()
      .from(trendCollections)
      .where(eq(trendCollections.isPublished, true))
      .orderBy(desc(trendCollections.publishAt));
    return reply.send({ items: cols });
  });

  app.get('/api/v1/trends/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const [col] = await db.select().from(trendCollections).where(eq(trendCollections.slug, slug)).limit(1);
    if (!col || !col.isPublished) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Collection not found' } });
    }
    const allStyles = await db.select().from(hairstyles).where(eq(hairstyles.isPublished, true));
    const styleMap = new Map(allStyles.map((s) => [s.id, toHairstyleDto(s)]));
    const items = col.hairstyleIds.map((id) => styleMap.get(id)).filter(Boolean);
    return reply.send({ collection: col, hairstyles: items });
  });
}
