import { z } from 'zod';
import { TryOnJobStatusSchema, TryOnTypeSchema } from './enums';

export const TryOnCreateRequestSchema = z.object({
  sourceAssetId: z.string().uuid(),
  type: TryOnTypeSchema,
  hairstyleId: z.string().uuid().optional(),
  referenceAssetId: z.string().uuid().optional(),
  hairColourHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  hairColourName: z.string().max(60).optional(),
  colourIntensity: z.number().min(0.1).max(1.0).default(0.65),
  beardStyleSlug: z.string().max(60).optional(),
  useAiProvider: z.boolean().optional(),
  idempotencyKey: z.string().min(8).max(128).optional(),
});
export type TryOnCreateRequest = z.infer<typeof TryOnCreateRequestSchema>;

export const TryOnJobResponseSchema = z.object({
  id: z.string().uuid(),
  sourceAssetId: z.string().uuid(),
  sourceImageUrl: z.string().nullable(),
  resultAssetId: z.string().uuid().nullable(),
  resultImageUrl: z.string().nullable(),
  type: TryOnTypeSchema,
  status: TryOnJobStatusSchema,
  hairstyleId: z.string().uuid().nullable(),
  hairColourHex: z.string().nullable(),
  beardStyleSlug: z.string().nullable(),
  modelName: z.string(),
  modelVersion: z.string(),
  processingMs: z.number().int().nullable(),
  errorMessage: z.string().nullable(),
  aiLabel: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TryOnJobResponse = z.infer<typeof TryOnJobResponseSchema>;

export const BeardStyleSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  category: z.enum(['clean', 'stubble', 'short', 'full', 'goatee', 'moustache']),
  maintenance: z.enum(['low', 'medium', 'high']),
});
export type BeardStyle = z.infer<typeof BeardStyleSchema>;

export const HairColourPresetSchema = z.object({
  id: z.string(),
  name: z.string(),
  hex: z.string(),
  category: z.enum(['natural', 'warm', 'cool', 'vivid']),
  disclaimer: z.string(),
});
export type HairColourPreset = z.infer<typeof HairColourPresetSchema>;
