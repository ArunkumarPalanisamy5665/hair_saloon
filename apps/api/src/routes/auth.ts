import crypto from 'crypto';
import { FastifyInstance } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import {
  ConsentUpdateSchema,
  LoginRequestSchema,
  OnboardingPreferencesSchema,
  PasswordResetRequestSchema,
  RefreshRequestSchema,
  RegisterRequestSchema,
  UserRole,
} from '@styleai/shared-types';
import { FREE_MONTHLY_CREDITS } from '@styleai/config';
import { AppDb } from '../db';
import {
  auditLogs,
  consents,
  creditLedger,
  faceAnalyses,
  groomingRoutines,
  haircutLogs,
  refreshTokens,
  savedLooks,
  subscriptions,
  tryOnJobs,
  uploadedAssets,
  userPreferences,
  users,
} from '../db/schema';
import { AuthService } from '../services/auth';
import { StorageService } from '../services/storage';
import { createAuthHooks } from '../middleware/auth';

export function registerAuthRoutes(
  app: FastifyInstance,
  db: AppDb,
  authService: AuthService,
  storage: StorageService
) {
  const { requireAuth } = createAuthHooks(authService);

  app.post('/api/v1/auth/register', async (request, reply) => {
    const parsed = RegisterRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid registration data', details: parsed.error.flatten() },
      });
    }

    const { email, password, displayName } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();
    const existing = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (existing.length > 0) {
      return reply.status(409).send({
        error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists' },
      });
    }

    const passwordHash = await authService.hashPassword(password);

    const createdUser = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          email: normalizedEmail,
          passwordHash,
          displayName,
          role: 'user',
          ageConfirmed: true,
          privateMode: true,
        })
        .returning();

      await tx.insert(userPreferences).values({ userId: u.id });
      await tx.insert(consents).values([
        { userId: u.id, consentType: 'privacy_policy', granted: true, version: '1.0' },
        { userId: u.id, consentType: 'model_training_opt_in', granted: false, version: '1.0' },
      ]);
      await tx.insert(subscriptions).values({
        userId: u.id,
        plan: 'free',
        status: 'active',
        creditsBalance: FREE_MONTHLY_CREDITS,
      });
      await tx.insert(creditLedger).values({
        userId: u.id,
        delta: FREE_MONTHLY_CREDITS,
        reason: 'initial_free_grant',
      });
      return u;
    });

    const accessToken = authService.signAccessToken({
      sub: createdUser.id,
      email: createdUser.email,
      role: createdUser.role as UserRole,
    });
    const refresh = authService.signRefreshToken(createdUser.id);
    await db.insert(refreshTokens).values({
      userId: createdUser.id,
      tokenHash: refresh.tokenHash,
      expiresAt: refresh.expiresAt,
    });

    return reply.status(201).send({
      accessToken,
      refreshToken: refresh.token,
      user: {
        id: createdUser.id,
        email: createdUser.email,
        displayName: createdUser.displayName,
        role: createdUser.role,
        locale: createdUser.locale,
        onboardingCompleted: createdUser.onboardingCompleted,
        privateMode: createdUser.privateMode,
        createdAt: createdUser.createdAt.toISOString(),
      },
    });
  });

  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = LoginRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid login payload' },
      });
    }

    const email = parsed.data.email.toLowerCase().trim();
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user || !user.isActive) {
      return reply.status(401).send({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    const ok = await authService.verifyPassword(parsed.data.password, user.passwordHash);
    if (!ok) {
      return reply.status(401).send({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    const accessToken = authService.signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role as UserRole,
    });
    const refresh = authService.signRefreshToken(user.id);
    await db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: refresh.tokenHash,
      expiresAt: refresh.expiresAt,
    });

    return reply.send({
      accessToken,
      refreshToken: refresh.token,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        locale: user.locale,
        onboardingCompleted: user.onboardingCompleted,
        privateMode: user.privateMode,
        createdAt: user.createdAt.toISOString(),
      },
    });
  });

  app.post('/api/v1/auth/refresh', async (request, reply) => {
    const parsed = RefreshRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Missing refreshToken' } });
    }

    let decoded: { sub: string; tokenHash: string };
    try {
      decoded = authService.verifyRefreshToken(parsed.data.refreshToken);
    } catch {
      return reply.status(401).send({ error: { code: 'INVALID_REFRESH', message: 'Refresh token invalid or expired' } });
    }

    const [stored] = await db
      .select()
      .from(refreshTokens)
      .where(and(eq(refreshTokens.tokenHash, decoded.tokenHash), isNull(refreshTokens.revokedAt)))
      .limit(1);

    if (!stored || stored.expiresAt < new Date()) {
      return reply.status(401).send({ error: { code: 'INVALID_REFRESH', message: 'Refresh token revoked or expired' } });
    }

    const [user] = await db.select().from(users).where(eq(users.id, stored.userId)).limit(1);
    if (!user || !user.isActive) {
      return reply.status(401).send({ error: { code: 'INVALID_REFRESH', message: 'Account inactive' } });
    }

    await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, stored.id));
    const nextRefresh = authService.signRefreshToken(user.id);
    await db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: nextRefresh.tokenHash,
      expiresAt: nextRefresh.expiresAt,
    });

    const accessToken = authService.signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role as UserRole,
    });

    return reply.send({ accessToken, refreshToken: nextRefresh.token });
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const parsed = RefreshRequestSchema.safeParse(request.body);
    if (parsed.success) {
      const tokenHash = crypto.createHash('sha256').update(parsed.data.refreshToken).digest('hex');
      await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.tokenHash, tokenHash));
    }
    return reply.status(204).send();
  });

  app.post('/api/v1/auth/password-reset/request', async (request, reply) => {
    const parsed = PasswordResetRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Valid email required' } });
    }
    return reply.send({
      message: 'If an account exists for this email, password reset instructions have been queued.',
    });
  });

  app.get('/api/v1/users/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'User not found' } });

    const [prefs] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1);
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).limit(1);
    const userConsents = await db.select().from(consents).where(eq(consents.userId, userId));

    return reply.send({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        locale: user.locale,
        onboardingCompleted: user.onboardingCompleted,
        privateMode: user.privateMode,
        createdAt: user.createdAt.toISOString(),
      },
      preferences: prefs ?? null,
      subscription: sub ?? null,
      consents: userConsents,
    });
  });

  app.patch('/api/v1/users/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const body = request.body as { displayName?: string; privateMode?: boolean; locale?: string };
    const [updated] = await db
      .update(users)
      .set({
        ...(body.displayName ? { displayName: body.displayName.slice(0, 80) } : {}),
        ...(typeof body.privateMode === 'boolean' ? { privateMode: body.privateMode } : {}),
        ...(body.locale ? { locale: body.locale.slice(0, 16) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    return reply.send({
      id: updated.id,
      email: updated.email,
      displayName: updated.displayName,
      role: updated.role,
      locale: updated.locale,
      onboardingCompleted: updated.onboardingCompleted,
      privateMode: updated.privateMode,
      createdAt: updated.createdAt.toISOString(),
    });
  });

  app.put('/api/v1/users/me/preferences', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = OnboardingPreferencesSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid preferences', details: parsed.error.flatten() } });
    }
    const userId = request.authUser!.id;
    const data = parsed.data;

    await db
      .insert(userPreferences)
      .values({
        userId,
        preferredLength: data.preferredLength ?? null,
        hairTexture: data.hairTexture ?? null,
        maintenanceTolerance: data.maintenanceTolerance ?? null,
        preferredOccasions: data.preferredOccasions ?? [],
        goals: data.goals ?? [],
        exclusions: data.exclusions ?? [],
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          ...(data.preferredLength !== undefined ? { preferredLength: data.preferredLength } : {}),
          ...(data.hairTexture !== undefined ? { hairTexture: data.hairTexture } : {}),
          ...(data.maintenanceTolerance !== undefined ? { maintenanceTolerance: data.maintenanceTolerance } : {}),
          ...(data.preferredOccasions !== undefined ? { preferredOccasions: data.preferredOccasions } : {}),
          ...(data.goals !== undefined ? { goals: data.goals } : {}),
          ...(data.exclusions !== undefined ? { exclusions: data.exclusions } : {}),
          updatedAt: new Date(),
        },
      });

    if (data.onboardingCompleted || data.locale) {
      await db
        .update(users)
        .set({
          ...(typeof data.onboardingCompleted === 'boolean' ? { onboardingCompleted: data.onboardingCompleted } : {}),
          ...(data.locale ? { locale: data.locale } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));
    }

    const [prefs] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1);
    return reply.send({ preferences: prefs });
  });

  app.post('/api/v1/users/me/consents', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = ConsentUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid consent payload' } });
    }
    const [created] = await db
      .insert(consents)
      .values({
        userId: request.authUser!.id,
        consentType: parsed.data.consentType,
        granted: parsed.data.granted,
        version: parsed.data.version,
      })
      .returning();

    return reply.status(201).send({ consent: created });
  });

  app.get('/api/v1/users/me/export', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    const [prefs] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1);
    const userConsents = await db.select().from(consents).where(eq(consents.userId, userId));
    const analyses = await db.select().from(faceAnalyses).where(eq(faceAnalyses.userId, userId));
    const looks = await db.select().from(savedLooks).where(eq(savedLooks.userId, userId));
    const routines = await db.select().from(groomingRoutines).where(eq(groomingRoutines.userId, userId));
    const logs = await db.select().from(haircutLogs).where(eq(haircutLogs.userId, userId));

    return reply.send({
      exportedAt: new Date().toISOString(),
      account: { id: user.id, email: user.email, displayName: user.displayName, createdAt: user.createdAt },
      preferences: prefs ?? null,
      consents: userConsents,
      faceAnalyses: analyses,
      savedLooks: looks,
      groomingRoutines: routines,
      haircutLogs: logs,
    });
  });

  app.delete('/api/v1/users/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const assets = await db.select().from(uploadedAssets).where(eq(uploadedAssets.userId, userId));
    for (const asset of assets) {
      await storage.deleteObject(asset.storageKey);
    }
    await db.insert(auditLogs).values({
      actorUserId: null,
      action: 'account_deleted',
      resourceType: 'user',
      resourceId: userId,
      metadata: { assetsDeleted: assets.length },
    });
    await db.delete(tryOnJobs).where(eq(tryOnJobs.userId, userId));
    await db.delete(users).where(eq(users.id, userId));
    return reply.status(204).send();
  });
}
