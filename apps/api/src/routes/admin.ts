import { FastifyInstance } from 'fastify';
import { desc, eq, sql } from 'drizzle-orm';
import {
  HairstyleCreateSchema,
  ReportResolveSchema,
  SalonCreateSchema,
  TrendCollectionCreateSchema,
} from '@styleai/shared-types';
import { AppDb } from '../db';
import {
  auditLogs,
  hairstyles,
  moderationReports,
  salons,
  subscriptions,
  trendCollections,
  tryOnJobs,
  users,
} from '../db/schema';
import { createAuthHooks } from '../middleware/auth';
import { AuthService } from '../services/auth';

export function registerAdminRoutes(
  app: FastifyInstance,
  db: AppDb,
  authService: AuthService
) {
  const { requireRole } = createAuthHooks(authService);
  const adminGuard = requireRole(['admin', 'moderator']);

  app.get('/api/v1/admin/overview', { preHandler: [adminGuard] }, async (_req, reply) => {
    const [{ totalUsers }] = await db.select({ totalUsers: sql<number>`count(*)::int` }).from(users);
    const [{ totalHairstyles }] = await db.select({ totalHairstyles: sql<number>`count(*)::int` }).from(hairstyles);
    const [{ totalJobs }] = await db.select({ totalJobs: sql<number>`count(*)::int` }).from(tryOnJobs);
    const [{ failedJobs }] = await db
      .select({ failedJobs: sql<number>`count(*)::int` })
      .from(tryOnJobs)
      .where(eq(tryOnJobs.status, 'failed'));
    const [{ openReports }] = await db
      .select({ openReports: sql<number>`count(*)::int` })
      .from(moderationReports)
      .where(eq(moderationReports.status, 'open'));

    return reply.send({
      totalUsers,
      totalHairstyles,
      totalJobs,
      failedJobs,
      openReports,
    });
  });

  app.get('/api/v1/admin/hairstyles', { preHandler: [adminGuard] }, async (_req, reply) => {
    const rows = await db.select().from(hairstyles).orderBy(desc(hairstyles.createdAt));
    return reply.send({ items: rows });
  });

  app.post('/api/v1/admin/hairstyles', { preHandler: [adminGuard] }, async (request, reply) => {
    const parsed = HairstyleCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid hairstyle payload', details: parsed.error.flatten() } });
    }
    const [created] = await db.insert(hairstyles).values(parsed.data).returning();
    await db.insert(auditLogs).values({
      actorUserId: request.authUser!.id,
      action: 'hairstyle_created',
      resourceType: 'hairstyle',
      resourceId: created.id,
      metadata: { slug: created.slug },
    });
    return reply.status(201).send(created);
  });

  app.patch('/api/v1/admin/hairstyles/:id', { preHandler: [adminGuard] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as Partial<{ isPublished: boolean; name: string; description: string }>;
    const [updated] = await db
      .update(hairstyles)
      .set({
        ...(typeof body.isPublished === 'boolean' ? { isPublished: body.isPublished } : {}),
        ...(body.name ? { name: body.name } : {}),
        ...(body.description ? { description: body.description } : {}),
      })
      .where(eq(hairstyles.id, id))
      .returning();

    if (!updated) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Hairstyle not found' } });

    await db.insert(auditLogs).values({
      actorUserId: request.authUser!.id,
      action: 'hairstyle_updated',
      resourceType: 'hairstyle',
      resourceId: id,
      metadata: body,
    });

    return reply.send(updated);
  });

  app.delete('/api/v1/admin/hairstyles/:id', { preHandler: [adminGuard] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await db.delete(hairstyles).where(eq(hairstyles.id, id));
    await db.insert(auditLogs).values({
      actorUserId: request.authUser!.id,
      action: 'hairstyle_deleted',
      resourceType: 'hairstyle',
      resourceId: id,
      metadata: {},
    });
    return reply.status(204).send();
  });

  app.post('/api/v1/admin/trends', { preHandler: [adminGuard] }, async (request, reply) => {
    const parsed = TrendCollectionCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid trend collection' } });
    }
    const [created] = await db
      .insert(trendCollections)
      .values({
        ...parsed.data,
        publishAt: parsed.data.publishAt ? new Date(parsed.data.publishAt) : new Date(),
      })
      .returning();
    return reply.status(201).send(created);
  });

  app.get('/api/v1/admin/jobs', { preHandler: [adminGuard] }, async (_req, reply) => {
    // Admin job monitoring excludes personal photo URLs for privacy
    const rows = await db
      .select({
        id: tryOnJobs.id,
        userId: tryOnJobs.userId,
        type: tryOnJobs.type,
        status: tryOnJobs.status,
        modelName: tryOnJobs.modelName,
        modelVersion: tryOnJobs.modelVersion,
        processingMs: tryOnJobs.processingMs,
        errorMessage: tryOnJobs.errorMessage,
        createdAt: tryOnJobs.createdAt,
      })
      .from(tryOnJobs)
      .orderBy(desc(tryOnJobs.createdAt))
      .limit(50);
    return reply.send({ items: rows });
  });

  app.get('/api/v1/admin/users', { preHandler: [adminGuard] }, async (_req, reply) => {
    // Support lookup without exposing passwords or personal photos
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
        plan: subscriptions.plan,
        creditsBalance: subscriptions.creditsBalance,
      })
      .from(users)
      .leftJoin(subscriptions, eq(users.id, subscriptions.userId))
      .orderBy(desc(users.createdAt))
      .limit(50);
    return reply.send({ items: rows });
  });

  app.get('/api/v1/admin/reports', { preHandler: [adminGuard] }, async (_req, reply) => {
    const rows = await db
      .select()
      .from(moderationReports)
      .orderBy(desc(moderationReports.createdAt))
      .limit(50);
    return reply.send({ items: rows });
  });

  app.patch('/api/v1/admin/reports/:id', { preHandler: [adminGuard] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = ReportResolveSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid report resolution' } });
    }
    const [updated] = await db
      .update(moderationReports)
      .set(parsed.data)
      .where(eq(moderationReports.id, id))
      .returning();
    if (!updated) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Report not found' } });

    await db.insert(auditLogs).values({
      actorUserId: request.authUser!.id,
      action: 'report_resolved',
      resourceType: 'moderation_report',
      resourceId: id,
      metadata: parsed.data,
    });
    return reply.send(updated);
  });

  app.post('/api/v1/admin/salons', { preHandler: [adminGuard] }, async (request, reply) => {
    const parsed = SalonCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid salon payload' } });
    }
    const [created] = await db.insert(salons).values(parsed.data).returning();
    return reply.status(201).send(created);
  });

  app.get('/api/v1/admin/audit-logs', { preHandler: [adminGuard] }, async (_req, reply) => {
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    return reply.send({ items: rows });
  });
}
