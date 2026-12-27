import { z } from 'zod';
import {
  FaceShapeSchema,
  HairLengthSchema,
  HairTextureSchema,
  MaintenanceLevelSchema,
  OccasionSchema,
  StyleCategorySchema,
  StylePreferenceSchema,
} from './enums';

export const HairstyleSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  length: HairLengthSchema,
  textures: z.array(HairTextureSchema),
  maintenance: MaintenanceLevelSchema,
  occasions: z.array(OccasionSchema),
  compatibleFaceShapes: z.array(FaceShapeSchema),
  stylingEffortMinutes: z.number().int().min(0).max(120),
  tags: z.array(z.string()),
  styleCategories: z.array(StyleCategorySchema).default(['unisex']),
  referenceImageUrl: z.string(),
  imageLicense: z.string().default('Unsplash License'),
  imageSource: z.string().default('unsplash'),
  imageAttribution: z.string().default(''),
  stylistNotes: z.string(),
  isPublished: z.boolean(),
  isSampleCatalogue: z.boolean(),
  createdAt: z.string(),
});
export type Hairstyle = z.infer<typeof HairstyleSchema>;

export const HairstyleCreateSchema = z.object({
  slug: z.string().min(2).max(100),
  name: z.string().min(2).max(120),
  description: z.string().min(10).max(1000),
  length: HairLengthSchema,
  textures: z.array(HairTextureSchema).min(1),
  maintenance: MaintenanceLevelSchema,
  occasions: z.array(OccasionSchema).min(1),
  compatibleFaceShapes: z.array(FaceShapeSchema).min(1),
  stylingEffortMinutes: z.number().int().min(0).max(120).default(10),
  tags: z.array(z.string().max(40)).default([]),
  styleCategories: z.array(StyleCategorySchema).min(1).default(['unisex']),
  referenceImageUrl: z.string().default(''),
  imageLicense: z.string().min(1).max(120).default('Unsplash License (commercial permitted)'),
  imageSource: z.string().min(1).max(80).default('unsplash'),
  imageAttribution: z.string().max(240).default(''),
  stylistNotes: z.string().max(500).default(''),
  isPublished: z.boolean().default(true),
  isSampleCatalogue: z.boolean().default(true),
});
export type HairstyleCreate = z.infer<typeof HairstyleCreateSchema>;

export const HairstyleUpdateSchema = HairstyleCreateSchema.partial();
export type HairstyleUpdate = z.infer<typeof HairstyleUpdateSchema>;

export const RecommendationRequestSchema = z.object({
  faceAnalysisId: z.string().uuid().optional(),
  faceShape: FaceShapeSchema.optional(),
  stylePreference: StylePreferenceSchema.optional(),
  preferredLength: HairLengthSchema.optional(),
  hairTexture: HairTextureSchema.optional(),
  maintenanceTolerance: MaintenanceLevelSchema.optional(),
  occasion: OccasionSchema.optional(),
  exclusions: z.array(z.string()).default([]),
  limit: z.number().int().min(1).max(30).default(10),
});
export type RecommendationRequest = z.infer<typeof RecommendationRequestSchema>;

export const RecommendationItemSchema = z.object({
  hairstyle: HairstyleSchema,
  score: z.number().min(0).max(100),
  reasons: z.array(z.string()),
});
export type RecommendationItem = z.infer<typeof RecommendationItemSchema>;

export const RecommendationFeedbackSchema = z.object({
  hairstyleId: z.string().uuid(),
  relevant: z.boolean(),
  reason: z.string().max(300).optional(),
});
export type RecommendationFeedback = z.infer<typeof RecommendationFeedbackSchema>;
