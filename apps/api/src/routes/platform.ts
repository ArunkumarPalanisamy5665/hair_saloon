import { FastifyInstance } from 'fastify';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  BookingCreateSchema,
  BookingStatusUpdateSchema,
  CommunityPostCreateSchema,
  ReportCreateSchema,
  SubscriptionCheckoutSchema,
} from '@styleai/shared-types';
import { FREE_MONTHLY_CREDITS, PREMIUM_MONTHLY_CREDITS } from '@styleai/config';
import { AppDb } from '../db';
import {
  bookings,
  communityPosts,
  creditLedger,
  moderationReports,
  postComments,
  postLikes,
  salons,
  salonServices,
  subscriptions,
  users,
} from '../db/schema';
import { createAuthHooks } from '../middleware/auth';
import { AuthService } from '../services/auth';

export function registerPlatformRoutes(
  app: FastifyInstance,
  db: AppDb,
  authService: AuthService
) {
  const { requireAuth } = createAuthHooks(authService);

  // Salons & Bookings (Release 3)
  app.get('/api/v1/salons', async (request, reply) => {
    const { city } = request.query as { city?: string };
    const allSalons = await db.select().from(salons).orderBy(salons.name);
    const filtered = city
      ? allSalons.filter((s) => s.city.toLowerCase().includes(city.toLowerCase()))
      : allSalons;
    const allServices = await db.select().from(salonServices);

    const items = filtered.map((s) => ({
      ...s,
      services: allServices.filter((svc) => svc.salonId === s.id),
    }));
    return reply.send({ items });
  });

  app.get('/api/v1/salons/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const [salon] = await db.select().from(salons).where(eq(salons.id, id)).limit(1);
    if (!salon) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Salon not found' } });
    const services = await db.select().from(salonServices).where(eq(salonServices.salonId, id));
    return reply.send({ salon, services });
  });

  app.get('/api/v1/bookings', { preHandler: [requireAuth] }, async (request, reply) => {
    const rows = await db
      .select()
      .from(bookings)
      .where(eq(bookings.userId, request.authUser!.id))
      .orderBy(desc(bookings.createdAt));
    return reply.send({ items: rows });
  });

  app.post('/api/v1/bookings', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = BookingCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid booking payload' } });
    }
    const [created] = await db
      .insert(bookings)
      .values({
        userId: request.authUser!.id,
        salonId: parsed.data.salonId,
        serviceId: parsed.data.serviceId,
        hairstyleId: parsed.data.hairstyleId ?? null,
        savedLookId: parsed.data.savedLookId ?? null,
        scheduledFor: new Date(parsed.data.scheduledFor),
        notes: parsed.data.notes,
        status: 'requested',
      })
      .returning();
    return reply.status(201).send(created);
  });

  app.patch('/api/v1/bookings/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = BookingStatusUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid status' } });
    }
    const [updated] = await db
      .update(bookings)
      .set({ status: parsed.data.status })
      .where(and(eq(bookings.id, id), eq(bookings.userId, request.authUser!.id)))
      .returning();
    if (!updated) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Booking not found' } });
    return reply.send(updated);
  });

  // Community & Sharing (Opt-in, Release 3)
  app.get('/api/v1/community/posts', async (_req, reply) => {
    const rows = await db
      .select({
        id: communityPosts.id,
        caption: communityPosts.caption,
        hairstyleId: communityPosts.hairstyleId,
        tags: communityPosts.tags,
        likesCount: communityPosts.likesCount,
        createdAt: communityPosts.createdAt,
        authorName: users.displayName,
        userId: communityPosts.userId,
      })
      .from(communityPosts)
      .innerJoin(users, eq(communityPosts.userId, users.id))
      .where(eq(communityPosts.isHidden, false))
      .orderBy(desc(communityPosts.createdAt))
      .limit(30);
    return reply.send({ items: rows });
  });

  app.post('/api/v1/community/posts', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = CommunityPostCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Explicit public consent and caption are required' },
      });
    }
    const [created] = await db
      .insert(communityPosts)
      .values({
        userId: request.authUser!.id,
        caption: parsed.data.caption,
        tryOnJobId: parsed.data.tryOnJobId ?? null,
        hairstyleId: parsed.data.hairstyleId ?? null,
        tags: parsed.data.tags,
      })
      .returning();
    return reply.status(201).send(created);
  });

  app.post('/api/v1/community/posts/:id/like', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const userId = request.authUser!.id;
    const existing = await db
      .select()
      .from(postLikes)
      .where(and(eq(postLikes.postId, id), eq(postLikes.userId, userId)))
      .limit(1);

    if (existing.length > 0) {
      await db.delete(postLikes).where(eq(postLikes.id, existing[0].id));
      await db
        .update(communityPosts)
        .set({ likesCount: sql`GREATEST(0, ${communityPosts.likesCount} - 1)` })
        .where(eq(communityPosts.id, id));
      return reply.send({ liked: false });
    }

    await db.insert(postLikes).values({ postId: id, userId });
    await db
      .update(communityPosts)
      .set({ likesCount: sql`${communityPosts.likesCount} + 1` })
      .where(eq(communityPosts.id, id));
    return reply.send({ liked: true });
  });

  app.post('/api/v1/community/posts/:id/comments', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as { body?: string };
    if (!body?.body || body.body.trim().length < 1) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Comment body required' } });
    }
    const [created] = await db
      .insert(postComments)
      .values({ postId: id, userId: request.authUser!.id, body: body.body.slice(0, 400) })
      .returning();
    return reply.status(201).send(created);
  });

  app.delete('/api/v1/community/posts/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await db
      .delete(communityPosts)
      .where(and(eq(communityPosts.id, id), eq(communityPosts.userId, request.authUser!.id)));
    return reply.status(204).send();
  });

  app.post('/api/v1/reports', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = ReportCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid report payload' } });
    }
    const [created] = await db
      .insert(moderationReports)
      .values({
        reporterUserId: request.authUser!.id,
        ...parsed.data,
      })
      .returning();
    return reply.status(201).send(created);
  });

  // Subscriptions & Credits
  app.get('/api/v1/subscriptions/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).limit(1);
    const ledger = await db
      .select()
      .from(creditLedger)
      .where(eq(creditLedger.userId, userId))
      .orderBy(desc(creditLedger.createdAt))
      .limit(20);
    return reply.send({ subscription: sub ?? null, ledger });
  });

  app.post('/api/v1/subscriptions/me/reward-credit', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const updated = await db.transaction(async (tx) => {
      const [sub] = await tx
        .update(subscriptions)
        .set({
          creditsBalance: sql`${subscriptions.creditsBalance} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.userId, userId))
        .returning();

      if (!sub) return null;

      await tx.insert(creditLedger).values({
        userId,
        delta: 1,
        reason: 'rewarded_ad_credit',
      });

      return sub;
    });

    if (!updated) {
      return reply.status(404).send({
        error: { code: 'SUBSCRIPTION_NOT_FOUND', message: 'Subscription not found' },
      });
    }

    return reply.send({ subscription: updated, granted: 1 });
  });

  app.post('/api/v1/subscriptions/checkout', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = SubscriptionCheckoutSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid plan' } });
    }
    const userId = request.authUser!.id;
    const isPremium = parsed.data.plan !== 'free';
    const grantCredits = isPremium ? PREMIUM_MONTHLY_CREDITS : FREE_MONTHLY_CREDITS;

    const [updated] = await db
      .update(subscriptions)
      .set({
        plan: parsed.data.plan,
        platform: parsed.data.platform,
        status: 'active',
        creditsBalance: grantCredits,
        renewsAt: new Date(Date.now() + 30 * 86400 * 1000),
        updatedAt: new Date(),
      })
      .where(eq(subscriptions.userId, userId))
      .returning();

    await db.insert(creditLedger).values({
      userId,
      delta: grantCredits,
      reason: `plan_activated_${parsed.data.plan}`,
    });

    return reply.send({ subscription: updated });
  });

  app.post('/api/v1/subscriptions/restore', { preHandler: [requireAuth] }, async (request, reply) => {
    const [sub] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, request.authUser!.id))
      .limit(1);
    return reply.send({ restored: true, subscription: sub ?? null });
  });
}
