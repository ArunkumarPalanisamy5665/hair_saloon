import { z } from 'zod';

export const FaceShapeSchema = z.enum([
  'oval',
  'round',
  'square',
  'heart',
  'diamond',
  'oblong',
  'undetermined',
]);
export type FaceShape = z.infer<typeof FaceShapeSchema>;

export const HairLengthSchema = z.enum(['short', 'medium', 'long']);
export type HairLength = z.infer<typeof HairLengthSchema>;

export const HairTextureSchema = z.enum(['straight', 'wavy', 'curly', 'coily', 'any']);
export type HairTexture = z.infer<typeof HairTextureSchema>;

export const StylePreferenceSchema = z.enum(['all', 'feminine', 'masculine', 'unisex']);
export type StylePreference = z.infer<typeof StylePreferenceSchema>;

export const StyleCategorySchema = z.enum(['feminine', 'masculine', 'unisex']);
export type StyleCategory = z.infer<typeof StyleCategorySchema>;

export const MaintenanceLevelSchema = z.enum(['low', 'medium', 'high']);
export type MaintenanceLevel = z.infer<typeof MaintenanceLevelSchema>;

export const OccasionSchema = z.enum(['everyday', 'professional', 'formal', 'athletic', 'creative']);
export type Occasion = z.infer<typeof OccasionSchema>;

export const TryOnJobStatusSchema = z.enum([
  'queued',
  'validating',
  'processing',
  'succeeded',
  'failed',
  'cancelled',
  'expired',
]);
export type TryOnJobStatus = z.infer<typeof TryOnJobStatusSchema>;

export const TryOnTypeSchema = z.enum(['hairstyle', 'hair_colour', 'beard', 'combined']);
export type TryOnType = z.infer<typeof TryOnTypeSchema>;

export const UserRoleSchema = z.enum(['user', 'admin', 'moderator', 'salon_partner']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const ConsentTypeSchema = z.enum([
  'privacy_policy',
  'face_processing',
  'model_training_opt_in',
  'notifications',
  'location_discovery',
]);
export type ConsentType = z.infer<typeof ConsentTypeSchema>;

export const SubscriptionPlanSchema = z.enum(['free', 'premium_monthly', 'premium_annual']);
export type SubscriptionPlan = z.infer<typeof SubscriptionPlanSchema>;

export const BookingStatusSchema = z.enum(['requested', 'confirmed', 'completed', 'cancelled']);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const ReportStatusSchema = z.enum(['open', 'reviewed', 'resolved', 'dismissed']);
export type ReportStatus = z.infer<typeof ReportStatusSchema>;
