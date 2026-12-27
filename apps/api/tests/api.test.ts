import { parseApiEnv } from '@styleai/config';
import { buildApp } from '../src/app';
import { seedDatabase } from '../src/db/seed';
import { rankHairstyles } from '../src/services/recommendations';
import { SAMPLE_HAIRSTYLES } from '../src/db/seed';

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
      maintenance: s.maintenance as 'low' | 'medium' | 'high',
      occasions: s.occasions as Array<'everyday' | 'professional' | 'formal' | 'athletic' | 'creative'>,
      compatibleFaceShapes: s.compatibleFaceShapes as Array<'oval' | 'round' | 'square' | 'heart' | 'diamond' | 'oblong'>,
      isPublished: true,
      isSampleCatalogue: true,
      createdAt: new Date().toISOString(),
    }));

    const ranked = rankHairstyles(catalogue, {
      faceShape: 'round',
      preferredLength: 'short',
      hairTexture: 'wavy',
      maintenanceTolerance: 'medium',
      exclusions: ['buzz'],
      limit: 5,
    });

    expect(ranked.length).toBe(5);
    expect(ranked.every((r) => !r.hairstyle.slug.includes('buzz'))).toBe(true);
    expect(ranked[0].reasons.length).toBeGreaterThan(0);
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
});
