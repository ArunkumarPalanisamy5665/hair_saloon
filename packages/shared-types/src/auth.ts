import { z } from 'zod';
import {
  ConsentTypeSchema,
  HairLengthSchema,
  HairTextureSchema,
  MaintenanceLevelSchema,
  OccasionSchema,
  UserRoleSchema,
} from './enums';

export const RegisterRequestSchema = z.object({
  email: z.string().email().max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must contain an uppercase letter')
    .regex(/[0-9]/, 'Password must contain a number'),
  displayName: z.string().min(2).max(80),
  ageConfirmed: z.literal(true, {
    errorMap: () => ({ message: 'You must confirm you are 18 or older' }),
  }),
  privacyAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Privacy policy acceptance is required' }),
  }),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

export const PasswordResetRequestSchema = z.object({
  email: z.string().email(),
});
export type PasswordResetRequest = z.infer<typeof PasswordResetRequestSchema>;

export const PasswordResetConfirmSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8).max(128),
});
export type PasswordResetConfirm = z.infer<typeof PasswordResetConfirmSchema>;

export const OnboardingPreferencesSchema = z.object({
  preferredLength: HairLengthSchema.optional(),
  hairTexture: HairTextureSchema.optional(),
  maintenanceTolerance: MaintenanceLevelSchema.optional(),
  preferredOccasions: z.array(OccasionSchema).max(5).optional(),
  goals: z.array(z.string().max(80)).max(8).optional(),
  exclusions: z.array(z.string().max(80)).max(10).optional(),
  locale: z.string().min(2).max(16).optional(),
  onboardingCompleted: z.boolean().optional(),
});
export type OnboardingPreferences = z.infer<typeof OnboardingPreferencesSchema>;

export const ConsentUpdateSchema = z.object({
  consentType: ConsentTypeSchema,
  granted: z.boolean(),
  version: z.string().min(1).max(32).default('1.0'),
});
export type ConsentUpdate = z.infer<typeof ConsentUpdateSchema>;

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  role: UserRoleSchema,
  locale: z.string(),
  onboardingCompleted: z.boolean(),
  privateMode: z.boolean(),
  createdAt: z.string(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;
