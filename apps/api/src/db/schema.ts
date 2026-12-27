import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  jsonb,
  real,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('user'), // user | admin | moderator | salon_partner
  locale: text('locale').notNull().default('en'),
  ageConfirmed: boolean('age_confirmed').notNull().default(false),
  onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
  privateMode: boolean('private_mode').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userPreferences = pgTable('user_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' })
    .unique(),
  preferredLength: text('preferred_length'),
  hairTexture: text('hair_texture'),
  stylePreference: text('style_preference').default('all').notNull(),
  maintenanceTolerance: text('maintenance_tolerance'),
  preferredOccasions: jsonb('preferred_occasions').$type<string[]>().default([]).notNull(),
  goals: jsonb('goals').$type<string[]>().default([]).notNull(),
  exclusions: jsonb('exclusions').$type<string[]>().default([]).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const consents = pgTable('consents', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  consentType: text('consent_type').notNull(),
  granted: boolean('granted').notNull(),
  version: text('version').notNull().default('1.0'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const refreshTokens = pgTable('refresh_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const uploadedAssets = pgTable('uploaded_assets', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose').notNull(),
  storageKey: text('storage_key').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSizeBytes: integer('file_size_bytes').notNull(),
  status: text('status').notNull().default('pending'), // pending | ready | deleted
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const faceAnalyses = pgTable('face_analyses', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  assetId: uuid('asset_id')
    .notNull()
    .references(() => uploadedAssets.id, { onDelete: 'cascade' }),
  faceShape: text('face_shape').notNull(),
  qualityStatus: text('quality_status').notNull(),
  uncertaintyNote: text('uncertainty_note').notNull(),
  explanation: text('explanation').notNull(),
  proportions: jsonb('proportions').$type<Record<string, number> | null>(),
  qualityReport: jsonb('quality_report').$type<Record<string, unknown>>().notNull(),
  modelVersion: text('model_version').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const hairstyles = pgTable('hairstyles', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  length: text('length').notNull(),
  textures: jsonb('textures').$type<string[]>().notNull(),
  maintenance: text('maintenance').notNull(),
  occasions: jsonb('occasions').$type<string[]>().notNull(),
  compatibleFaceShapes: jsonb('compatible_face_shapes').$type<string[]>().notNull(),
  stylingEffortMinutes: integer('styling_effort_minutes').notNull().default(10),
  tags: jsonb('tags').$type<string[]>().default([]).notNull(),
  styleCategories: jsonb('style_categories').$type<string[]>().default(['unisex']).notNull(),
  referenceImageUrl: text('reference_image_url').notNull(),
  imageLicense: text('image_license').default('Unsplash License (commercial permitted)').notNull(),
  imageSource: text('image_source').default('unsplash').notNull(),
  imageAttribution: text('image_attribution').default('').notNull(),
  stylistNotes: text('stylist_notes').notNull().default(''),
  isPublished: boolean('is_published').notNull().default(true),
  isSampleCatalogue: boolean('is_sample_catalogue').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const recommendationFeedback = pgTable('recommendation_feedback', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  hairstyleId: uuid('hairstyle_id')
    .notNull()
    .references(() => hairstyles.id, { onDelete: 'cascade' }),
  relevant: boolean('relevant').notNull(),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tryOnJobs = pgTable('try_on_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sourceAssetId: uuid('source_asset_id')
    .notNull()
    .references(() => uploadedAssets.id, { onDelete: 'cascade' }),
  referenceAssetId: uuid('reference_asset_id').references(() => uploadedAssets.id, {
    onDelete: 'set null',
  }),
  resultAssetId: uuid('result_asset_id').references(() => uploadedAssets.id, {
    onDelete: 'set null',
  }),
  type: text('type').notNull(), // hairstyle | hair_colour | beard | combined
  status: text('status').notNull().default('queued'),
  hairstyleId: uuid('hairstyle_id').references(() => hairstyles.id, { onDelete: 'set null' }),
  hairColourHex: text('hair_colour_hex'),
  colourIntensity: real('colour_intensity').default(0.65),
  beardStyleSlug: text('beard_style_slug'),
  idempotencyKey: text('idempotency_key'),
  modelName: text('model_name').notNull().default('pending'),
  modelVersion: text('model_version').notNull().default('pending'),
  processingMs: integer('processing_ms'),
  errorMessage: text('error_message'),
  aiLabel: text('ai_label').notNull().default('AI-generated preview'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const savedLooks = pgTable('saved_looks', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  collectionName: text('collection_name').notNull().default('Favourites'),
  hairstyleId: uuid('hairstyle_id').references(() => hairstyles.id, { onDelete: 'set null' }),
  tryOnJobId: uuid('try_on_job_id').references(() => tryOnJobs.id, { onDelete: 'set null' }),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const groomingRoutines = pgTable('grooming_routines', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  category: text('category').notNull(),
  frequencyDays: integer('frequency_days').notNull(),
  steps: jsonb('steps').$type<string[]>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const reminders = pgTable('reminders', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  routineId: uuid('routine_id').references(() => groomingRoutines.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  reminderType: text('reminder_type').notNull(),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
  repeatIntervalDays: integer('repeat_interval_days'),
  completed: boolean('completed').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const haircutLogs = pgTable('haircut_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  cutDate: text('cut_date').notNull(),
  salonName: text('salon_name'),
  hairstyleName: text('hairstyle_name'),
  nextRecommendedDate: text('next_recommended_date'),
  progressAssetId: uuid('progress_asset_id').references(() => uploadedAssets.id, {
    onDelete: 'set null',
  }),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const trendCollections = pgTable('trend_collections', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  season: text('season').notNull(),
  hairstyleIds: jsonb('hairstyle_ids').$type<string[]>().notNull(),
  isPublished: boolean('is_published').notNull().default(true),
  publishAt: timestamp('publish_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const salons = pgTable('salons', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  city: text('city').notNull(),
  address: text('address').notNull(),
  latitude: real('latitude').notNull(),
  longitude: real('longitude').notNull(),
  openingHours: text('opening_hours').notNull(),
  phone: text('phone'),
  verifiedBusiness: boolean('verified_business').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const salonServices = pgTable('salon_services', {
  id: uuid('id').defaultRandom().primaryKey(),
  salonId: uuid('salon_id')
    .notNull()
    .references(() => salons.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  priceCents: integer('price_cents').notNull(),
  currency: text('currency').notNull().default('INR'),
});

export const bookings = pgTable('bookings', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  salonId: uuid('salon_id')
    .notNull()
    .references(() => salons.id, { onDelete: 'cascade' }),
  serviceId: uuid('service_id')
    .notNull()
    .references(() => salonServices.id, { onDelete: 'cascade' }),
  hairstyleId: uuid('hairstyle_id').references(() => hairstyles.id, { onDelete: 'set null' }),
  savedLookId: uuid('saved_look_id').references(() => savedLooks.id, { onDelete: 'set null' }),
  scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('requested'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const communityPosts = pgTable('community_posts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  caption: text('caption').notNull(),
  tryOnJobId: uuid('try_on_job_id').references(() => tryOnJobs.id, { onDelete: 'set null' }),
  hairstyleId: uuid('hairstyle_id').references(() => hairstyles.id, { onDelete: 'set null' }),
  tags: jsonb('tags').$type<string[]>().default([]).notNull(),
  likesCount: integer('likes_count').notNull().default(0),
  isHidden: boolean('is_hidden').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const postComments = pgTable('post_comments', {
  id: uuid('id').defaultRandom().primaryKey(),
  postId: uuid('post_id')
    .notNull()
    .references(() => communityPosts.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const postLikes = pgTable(
  'post_likes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    postId: uuid('post_id')
      .notNull()
      .references(() => communityPosts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [uniqueIndex('post_likes_unique').on(t.postId, t.userId)]
);

export const moderationReports = pgTable('moderation_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  reporterUserId: uuid('reporter_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  targetType: text('target_type').notNull(),
  targetId: uuid('target_id').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('open'),
  resolutionNote: text('resolution_note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' })
    .unique(),
  plan: text('plan').notNull().default('free'),
  status: text('status').notNull().default('active'),
  creditsBalance: integer('credits_balance').notNull().default(5),
  platform: text('platform').notNull().default('web'),
  renewsAt: timestamp('renews_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const creditLedger = pgTable('credit_ledger', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  delta: integer('delta').notNull(),
  reason: text('reason').notNull(),
  referenceId: uuid('reference_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
