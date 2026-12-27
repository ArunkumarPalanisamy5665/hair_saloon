import { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import {
  GroomingRoutineCreateSchema,
  HaircutLogCreateSchema,
  ReminderCreateSchema,
  SavedLookCreateSchema,
  StylistChatRequestSchema,
} from '@styleai/shared-types';
import { AppDb } from '../db';
import { groomingRoutines, haircutLogs, reminders, savedLooks } from '../db/schema';
import { createAuthHooks } from '../middleware/auth';
import { AuthService } from '../services/auth';

const MEDICAL_KEYWORDS = [
  'alopecia',
  'hair loss',
  'balding',
  'scalp infection',
  'psoriasis',
  'eczema',
  'fungal',
  'dermatitis',
  'ringworm',
  'diagnose',
  'prescription',
  'minoxidil',
  'finasteride',
];

export function registerLifestyleRoutes(
  app: FastifyInstance,
  db: AppDb,
  authService: AuthService
) {
  const { requireAuth } = createAuthHooks(authService);

  // Saved Looks
  app.get('/api/v1/saved-looks', { preHandler: [requireAuth] }, async (request, reply) => {
    const rows = await db
      .select()
      .from(savedLooks)
      .where(eq(savedLooks.userId, request.authUser!.id))
      .orderBy(desc(savedLooks.createdAt));
    return reply.send({ items: rows });
  });

  app.post('/api/v1/saved-looks', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = SavedLookCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid saved look' } });
    }
    const [created] = await db
      .insert(savedLooks)
      .values({
        userId: request.authUser!.id,
        title: parsed.data.title,
        collectionName: parsed.data.collectionName,
        hairstyleId: parsed.data.hairstyleId ?? null,
        tryOnJobId: parsed.data.tryOnJobId ?? null,
        notes: parsed.data.notes,
      })
      .returning();
    return reply.status(201).send(created);
  });

  app.delete('/api/v1/saved-looks/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await db.delete(savedLooks).where(and(eq(savedLooks.id, id), eq(savedLooks.userId, request.authUser!.id)));
    return reply.status(204).send();
  });

  // Grooming Routines
  app.get('/api/v1/routines', { preHandler: [requireAuth] }, async (request, reply) => {
    const rows = await db
      .select()
      .from(groomingRoutines)
      .where(eq(groomingRoutines.userId, request.authUser!.id))
      .orderBy(desc(groomingRoutines.createdAt));
    return reply.send({ items: rows });
  });

  app.post('/api/v1/routines', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = GroomingRoutineCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid routine' } });
    }
    const [created] = await db
      .insert(groomingRoutines)
      .values({
        userId: request.authUser!.id,
        ...parsed.data,
      })
      .returning();
    return reply.status(201).send(created);
  });

  app.delete('/api/v1/routines/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await db.delete(groomingRoutines).where(and(eq(groomingRoutines.id, id), eq(groomingRoutines.userId, request.authUser!.id)));
    return reply.status(204).send();
  });

  // Reminders
  app.get('/api/v1/reminders', { preHandler: [requireAuth] }, async (request, reply) => {
    const rows = await db
      .select()
      .from(reminders)
      .where(eq(reminders.userId, request.authUser!.id))
      .orderBy(reminders.scheduledAt);
    return reply.send({ items: rows });
  });

  app.post('/api/v1/reminders', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = ReminderCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid reminder' } });
    }
    const [created] = await db
      .insert(reminders)
      .values({
        userId: request.authUser!.id,
        routineId: parsed.data.routineId ?? null,
        title: parsed.data.title,
        reminderType: parsed.data.reminderType,
        scheduledAt: new Date(parsed.data.scheduledAt),
        repeatIntervalDays: parsed.data.repeatIntervalDays ?? null,
      })
      .returning();
    return reply.status(201).send(created);
  });

  app.patch('/api/v1/reminders/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as { completed?: boolean; title?: string };
    const [updated] = await db
      .update(reminders)
      .set({
        ...(typeof body.completed === 'boolean' ? { completed: body.completed } : {}),
        ...(body.title ? { title: body.title.slice(0, 100) } : {}),
      })
      .where(and(eq(reminders.id, id), eq(reminders.userId, request.authUser!.id)))
      .returning();
    if (!updated) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Reminder not found' } });
    return reply.send(updated);
  });

  app.delete('/api/v1/reminders/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await db.delete(reminders).where(and(eq(reminders.id, id), eq(reminders.userId, request.authUser!.id)));
    return reply.status(204).send();
  });

  // Haircut Calendar & Progress Tracker
  app.get('/api/v1/haircut-logs', { preHandler: [requireAuth] }, async (request, reply) => {
    const rows = await db
      .select()
      .from(haircutLogs)
      .where(eq(haircutLogs.userId, request.authUser!.id))
      .orderBy(desc(haircutLogs.cutDate));
    return reply.send({ items: rows });
  });

  app.post('/api/v1/haircut-logs', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = HaircutLogCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid haircut log' } });
    }
    const [created] = await db
      .insert(haircutLogs)
      .values({
        userId: request.authUser!.id,
        cutDate: parsed.data.cutDate,
        salonName: parsed.data.salonName ?? null,
        hairstyleName: parsed.data.hairstyleName ?? null,
        nextRecommendedDate: parsed.data.nextRecommendedDate ?? null,
        progressAssetId: parsed.data.progressAssetId ?? null,
        notes: parsed.data.notes,
      })
      .returning();
    return reply.status(201).send(created);
  });

  app.delete('/api/v1/haircut-logs/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    await db.delete(haircutLogs).where(and(eq(haircutLogs.id, id), eq(haircutLogs.userId, request.authUser!.id)));
    return reply.status(204).send();
  });

  // AI Grooming & Style Assistant (with strict non-medical guardrails)
  app.post('/api/v1/stylist-chat', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = StylistChatRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid chat message' } });
    }

    const msgLower = parsed.data.message.toLowerCase();
    const isMedical = MEDICAL_KEYWORDS.some((kw) => msgLower.includes(kw));

    if (isMedical) {
      return reply.send({
        reply:
          'StyleAI cannot diagnose hair loss, scalp conditions, or skin concerns, and cannot recommend medical treatments. Please consult a qualified dermatologist or healthcare professional for medical advice.',
        disclaimer: 'General style information only — not medical advice.',
        isMedicalRedirect: true,
      });
    }

    const tips: string[] = [];
    if (parsed.data.faceShape) {
      tips.push(`For ${parsed.data.faceShape} proportions, balanced volume and clean temple framing tend to work well.`);
    }
    if (parsed.data.hairTexture) {
      tips.push(`With ${parsed.data.hairTexture} hair, lightweight leave-in products help maintain natural movement without weighing strands down.`);
    }
    if (msgLower.includes('beard')) {
      tips.push('Keep cheek lines natural and define the neckline roughly two fingers above the Adam’s apple for a crisp frame.');
    } else if (msgLower.includes('wash') || msgLower.includes('routine')) {
      tips.push('Most hair types benefit from washing 2–4 times per week with a gentle cleanser and conditioning mid-lengths to ends.');
    } else {
      tips.push('Bring a clear reference photo to your stylist and mention how many minutes you prefer to spend styling each morning.');
    }

    return reply.send({
      reply: tips.join(' '),
      disclaimer: 'General grooming & styling guidance — not professional medical or salon guarantee.',
      isMedicalRedirect: false,
    });
  });
}
