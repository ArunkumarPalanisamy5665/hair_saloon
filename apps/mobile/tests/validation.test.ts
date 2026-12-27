import {
  RegisterRequestSchema,
  TryOnCreateRequestSchema,
  OnboardingPreferencesSchema,
} from '@styleai/shared-types';
import { StyleAiClient } from '@styleai/api-client';

describe('Mobile Shared Schemas & Client', () => {
  it('validates registration requires 18+ age and privacy acceptance', () => {
    const failRes = RegisterRequestSchema.safeParse({
      email: 'alex@example.com',
      password: 'Password123',
      displayName: 'Alex',
      ageConfirmed: false,
      privacyAccepted: true,
    });
    expect(failRes.success).toBe(false);

    const okRes = RegisterRequestSchema.safeParse({
      email: 'alex@example.com',
      password: 'Password123',
      displayName: 'Alex',
      ageConfirmed: true,
      privacyAccepted: true,
    });
    expect(okRes.success).toBe(true);
  });

  it('validates try-on hex colour format and intensity bounds', () => {
    const badHex = TryOnCreateRequestSchema.safeParse({
      sourceAssetId: '00000000-0000-0000-0000-000000000001',
      type: 'hair_colour',
      hairColourHex: 'red',
    });
    expect(badHex.success).toBe(false);

    const ok = TryOnCreateRequestSchema.safeParse({
      sourceAssetId: '00000000-0000-0000-0000-000000000001',
      type: 'hair_colour',
      hairColourHex: '#6F3E28',
      colourIntensity: 0.7,
    });
    expect(ok.success).toBe(true);
  });

  it('validates onboarding preferences', () => {
    const res = OnboardingPreferencesSchema.safeParse({
      preferredLength: 'short',
      hairTexture: 'curly',
      maintenanceTolerance: 'low',
      onboardingCompleted: true,
    });
    expect(res.success).toBe(true);
  });

  it('configures StyleAiClient baseUrl', () => {
    const client = new StyleAiClient('http://localhost:3001/api/v1');
    expect(client.getBaseUrl()).toBe('http://localhost:3001/api/v1');
  });
});
