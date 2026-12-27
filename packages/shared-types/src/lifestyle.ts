import { z } from 'zod';
import { BookingStatusSchema, ReportStatusSchema, SubscriptionPlanSchema } from './enums';

export const SavedLookCreateSchema = z.object({
  title: z.string().min(1).max(100),
  collectionName: z.string().max(60).default('Favourites'),
  hairstyleId: z.string().uuid().optional(),
  tryOnJobId: z.string().uuid().optional(),
  notes: z.string().max(500).default(''),
});
export type SavedLookCreate = z.infer<typeof SavedLookCreateSchema>;

export const GroomingRoutineCreateSchema = z.object({
  title: z.string().min(2).max(100),
  category: z.enum(['wash', 'styling', 'trim', 'beard', 'scalp_care']),
  frequencyDays: z.number().int().min(1).max(180),
  steps: z.array(z.string().max(200)).min(1).max(12),
});
export type GroomingRoutineCreate = z.infer<typeof GroomingRoutineCreateSchema>;

export const ReminderCreateSchema = z.object({
  routineId: z.string().uuid().optional(),
  title: z.string().min(2).max(100),
  reminderType: z.enum(['haircut', 'wash', 'trim', 'beard', 'custom']),
  scheduledAt: z.string().datetime(),
  repeatIntervalDays: z.number().int().min(1).max(365).optional(),
});
export type ReminderCreate = z.infer<typeof ReminderCreateSchema>;

export const HaircutLogCreateSchema = z.object({
  cutDate: z.string(),
  salonName: z.string().max(120).optional(),
  hairstyleName: z.string().max(120).optional(),
  nextRecommendedDate: z.string().optional(),
  progressAssetId: z.string().uuid().optional(),
  notes: z.string().max(500).default(''),
});
export type HaircutLogCreate = z.infer<typeof HaircutLogCreateSchema>;

export const TrendCollectionCreateSchema = z.object({
  slug: z.string().min(2).max(100),
  title: z.string().min(2).max(120),
  subtitle: z.string().max(250),
  season: z.string().max(40),
  hairstyleIds: z.array(z.string().uuid()),
  isPublished: z.boolean().default(true),
  publishAt: z.string().datetime().optional(),
});
export type TrendCollectionCreate = z.infer<typeof TrendCollectionCreateSchema>;

export const SalonCreateSchema = z.object({
  name: z.string().min(2).max(140),
  city: z.string().min(2).max(80),
  address: z.string().min(5).max(250),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  openingHours: z.string().max(200),
  phone: z.string().max(30).optional(),
  verifiedBusiness: z.boolean().default(false),
});
export type SalonCreate = z.infer<typeof SalonCreateSchema>;

export const BookingCreateSchema = z.object({
  salonId: z.string().uuid(),
  serviceId: z.string().uuid(),
  hairstyleId: z.string().uuid().optional(),
  savedLookId: z.string().uuid().optional(),
  scheduledFor: z.string().datetime(),
  notes: z.string().max(400).default(''),
});
export type BookingCreate = z.infer<typeof BookingCreateSchema>;

export const BookingStatusUpdateSchema = z.object({
  status: BookingStatusSchema,
});

export const CommunityPostCreateSchema = z.object({
  caption: z.string().min(1).max(500),
  tryOnJobId: z.string().uuid().optional(),
  hairstyleId: z.string().uuid().optional(),
  tags: z.array(z.string().max(30)).max(8).default([]),
  explicitPublicConsent: z.literal(true, {
    errorMap: () => ({ message: 'Explicit public sharing consent is required' }),
  }),
});
export type CommunityPostCreate = z.infer<typeof CommunityPostCreateSchema>;

export const ReportCreateSchema = z.object({
  targetType: z.enum(['post', 'comment', 'user', 'salon']),
  targetId: z.string().uuid(),
  reason: z.string().min(5).max(400),
});
export type ReportCreate = z.infer<typeof ReportCreateSchema>;

export const ReportResolveSchema = z.object({
  status: ReportStatusSchema,
  resolutionNote: z.string().max(400).optional(),
});

export const SubscriptionCheckoutSchema = z.object({
  plan: SubscriptionPlanSchema,
  platform: z.enum(['ios', 'android', 'web']).default('web'),
  receiptToken: z.string().optional(),
});

export const StylistChatRequestSchema = z.object({
  message: z.string().min(2).max(600),
  faceShape: z.string().optional(),
  hairTexture: z.string().optional(),
});
