import { z } from 'zod';
import { FaceShapeSchema } from './enums';

export const PresignUploadRequestSchema = z.object({
  purpose: z.enum(['face_analysis', 'try_on_source', 'progress_photo', 'community_post']),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  fileSizeBytes: z.number().int().positive().max(10 * 1024 * 1024),
  width: z.number().int().positive().max(8192).optional(),
  height: z.number().int().positive().max(8192).optional(),
});
export type PresignUploadRequest = z.infer<typeof PresignUploadRequestSchema>;

export const CompleteUploadRequestSchema = z.object({
  assetId: z.string().uuid(),
});
export type CompleteUploadRequest = z.infer<typeof CompleteUploadRequestSchema>;

export const ImageQualityReportSchema = z.object({
  passed: z.boolean(),
  faceCount: z.number().int().min(0),
  blurScore: z.number().min(0),
  brightnessScore: z.number().min(0).max(255),
  faceAreaRatio: z.number().min(0).max(1),
  yawDegrees: z.number(),
  pitchDegrees: z.number(),
  rollDegrees: z.number(),
  issues: z.array(z.string()),
  guidance: z.string().nullable(),
});
export type ImageQualityReport = z.infer<typeof ImageQualityReportSchema>;

export const FaceProportionsSchema = z.object({
  faceLengthPx: z.number().nonnegative(),
  foreheadWidthPx: z.number().nonnegative(),
  cheekboneWidthPx: z.number().nonnegative(),
  jawWidthPx: z.number().nonnegative(),
  lengthToWidthRatio: z.number().nonnegative(),
  foreheadToJawRatio: z.number().nonnegative(),
  cheekboneToJawRatio: z.number().nonnegative(),
});
export type FaceProportions = z.infer<typeof FaceProportionsSchema>;

export const FaceAnalysisCreateSchema = z.object({
  assetId: z.string().uuid(),
});
export type FaceAnalysisCreate = z.infer<typeof FaceAnalysisCreateSchema>;

export const FaceAnalysisResponseSchema = z.object({
  id: z.string().uuid(),
  assetId: z.string().uuid(),
  faceShape: FaceShapeSchema,
  qualityStatus: z.enum(['good', 'acceptable', 'poor']),
  uncertaintyNote: z.string(),
  explanation: z.string(),
  proportions: FaceProportionsSchema.nullable(),
  qualityReport: ImageQualityReportSchema,
  modelVersion: z.string(),
  createdAt: z.string(),
});
export type FaceAnalysisResponse = z.infer<typeof FaceAnalysisResponseSchema>;
