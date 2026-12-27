import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import IORedis from 'ioredis';
import { ApiEnv } from '@styleai/config';
import { createDb } from './db';
import { AuthService } from './services/auth';
import { StorageService } from './services/storage';
import { AiServiceClient } from './services/ai-client';
import { createTryOnQueue, createTryOnWorker } from './workers/tryon-worker';
import { registerAuthRoutes } from './routes/auth';
import { registerMediaAndAiRoutes } from './routes/media-and-ai';
import { registerCatalogueRoutes } from './routes/catalogue';
import { registerLifestyleRoutes } from './routes/lifestyle';
import { registerPlatformRoutes } from './routes/platform';
import { registerAdminRoutes } from './routes/admin';

export interface BuildAppOptions {
  env: ApiEnv;
  enableWorker?: boolean;
}

export async function buildApp(options: BuildAppOptions) {
  const { env, enableWorker = true } = options;

  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'test' ? 'silent' : 'info',
      redact: ['req.headers.authorization', 'body.password', 'body.refreshToken'],
    },
    bodyLimit: 12 * 1024 * 1024,
  });

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    if (!body || (typeof body === 'string' && body.trim() === '')) {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(body as string));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: env.CORS_ORIGINS.split(',').map((s) => s.trim()),
    credentials: true,
  });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
  await app.register(rateLimit, {
    max: env.NODE_ENV === 'test' ? 1000 : 120,
    timeWindow: '1 minute',
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'StyleAI API',
        description: 'Production REST API for StyleAI hairstyle, grooming & virtual try-on platform',
        version: '1.0.0',
      },
    },
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  const { db, pool } = createDb(env.DATABASE_URL);
  const redis = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const authService = new AuthService(
    env.JWT_ACCESS_SECRET,
    env.JWT_REFRESH_SECRET,
    env.JWT_ACCESS_TTL_SECONDS,
    env.JWT_REFRESH_TTL_SECONDS
  );
  const storage = new StorageService(
    env.STORAGE_LOCAL_DIR,
    env.SIGNED_URL_SECRET,
    env.API_PUBLIC_URL,
    env.SIGNED_URL_TTL_SECONDS
  );
  await storage.ensureDir();

  const aiClient = new AiServiceClient(env.AI_SERVICE_URL, env.AI_SERVICE_INTERNAL_KEY);
  const tryOnQueue = createTryOnQueue(redis);
  const worker = enableWorker
    ? createTryOnWorker(redis, db, storage, aiClient, env.IMAGE_RETENTION_DAYS)
    : null;

  app.get('/health', async () => {
    let aiHealth = { status: 'unreachable' };
    try {
      aiHealth = await aiClient.health();
    } catch {
      // ignore if AI service is not running in unit test mode
    }
    return { status: 'ok', api: 'healthy', ai: aiHealth };
  });

  registerAuthRoutes(app, db, authService, storage);
  registerMediaAndAiRoutes(
    app,
    db,
    authService,
    storage,
    aiClient,
    tryOnQueue,
    env.IMAGE_RETENTION_DAYS,
    env.TRYON_ENABLED
  );
  registerCatalogueRoutes(app, db, authService);
  registerLifestyleRoutes(app, db, authService);
  registerPlatformRoutes(app, db, authService);
  registerAdminRoutes(app, db, authService);

  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error);
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    reply.status(status).send({
      error: {
        code: 'INTERNAL_ERROR',
        message:
          status >= 500
            ? 'An unexpected server error occurred'
            : error instanceof Error
              ? error.message
              : 'Request error',
      },
    });
  });

  app.addHook('onClose', async () => {
    if (worker) await worker.close();
    await tryOnQueue.close();
    await redis.quit();
    await pool.end();
  });

  return { app, db, storage };
}
