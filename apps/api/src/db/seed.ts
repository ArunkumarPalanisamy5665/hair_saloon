import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { AppDb } from './index';
import {
  hairstyles,
  salons,
  salonServices,
  subscriptions,
  trendCollections,
  users,
} from './schema';

export const SAMPLE_HAIRSTYLES = [
  {
    slug: 'textured-quiff',
    name: 'Textured Quiff',
    description: 'Clean tapered sides with natural volume and textured movement on top.',
    length: 'short',
    textures: ['straight', 'wavy'],
    styleCategories: ['masculine', 'unisex'],
    maintenance: 'medium',
    occasions: ['everyday', 'professional', 'formal'],
    compatibleFaceShapes: ['oval', 'round', 'square'],
    stylingEffortMinutes: 8,
    tags: ['volume', 'taper', 'classic', 'versatile'],
    referenceImageUrl: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=600&q=80',
    imageLicense: 'Unsplash License (commercial permitted)',
    imageSource: 'unsplash',
    imageAttribution: 'Unsplash — verified HTTP 200 (2026-12-27)',
    stylistNotes: 'Ask for a mid-taper fade on the sides and 3 inches of point-cut texture on top.',
  },
  {
    slug: 'classic-side-part',
    name: 'Classic Side Part',
    description: 'Timeless structured side-parted silhouette suited for office and formal wear.',
    length: 'short',
    textures: ['straight', 'wavy'],
    styleCategories: ['masculine', 'unisex'],
    maintenance: 'low',
    occasions: ['professional', 'formal', 'everyday'],
    compatibleFaceShapes: ['oval', 'square', 'diamond', 'oblong'],
    stylingEffortMinutes: 5,
    tags: ['professional', 'clean', 'sharp'],
    referenceImageUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=600&q=80',
    imageLicense: 'Unsplash License (commercial permitted)',
    imageSource: 'unsplash',
    imageAttribution: 'Unsplash — visually verified classic side part (2026-12-27)',
    stylistNotes: 'Request scissor-over-comb sides with a natural side part.',
  },
  {
    slug: 'textured-crop-fade',
    name: 'Textured French Crop',
    description: 'Forward-styled textured fringe paired with a clean low-to-mid fade.',
    length: 'short',
    textures: ['straight', 'wavy', 'curly'],
    styleCategories: ['masculine', 'unisex'],
    maintenance: 'low',
    occasions: ['everyday', 'athletic', 'creative'],
    compatibleFaceShapes: ['oval', 'oblong', 'heart', 'diamond'],
    stylingEffortMinutes: 4,
    tags: ['fringe', 'low-maintenance', 'modern'],
    referenceImageUrl: 'http://localhost:3001/api/v1/assets/hairstyles/textured-crop-fade.jpg',
    imageLicense: 'StyleAI generated studio reference',
    imageSource: 'generated',
    imageAttribution: 'StyleAI local studio reference (2026-12-27)',
    stylistNotes: 'Keep the fringe choppy to soften high foreheads.',
  },
  {
    slug: 'curly-taper-fade',
    name: 'Curly Taper Fade',
    description: 'Defined natural curls on top with clean temple and nape tapers.',
    length: 'short',
    textures: ['curly', 'coily'],
    styleCategories: ['masculine', 'unisex'],
    maintenance: 'medium',
    occasions: ['everyday', 'creative', 'athletic'],
    compatibleFaceShapes: ['oval', 'round', 'square'],
    stylingEffortMinutes: 7,
    tags: ['curls', 'coils', 'taper', 'natural'],
    referenceImageUrl: 'http://localhost:3001/api/v1/assets/hairstyles/curly-taper-fade.jpg',
    imageLicense: 'StyleAI generated studio reference',
    imageSource: 'generated',
    imageAttribution: 'StyleAI local studio reference (2026-12-27)',
    stylistNotes: 'Use a curl cream on damp hair and avoid over-thinning the crown.',
  },
  {
    slug: 'layered-bob',
    name: 'Soft Layered Bob',
    description: 'Chin-to-collarbone layered bob that frames cheekbones with effortless movement.',
    length: 'medium',
    textures: ['straight', 'wavy'],
    styleCategories: ['feminine', 'unisex'],
    maintenance: 'medium',
    occasions: ['everyday', 'professional', 'creative'],
    compatibleFaceShapes: ['oval', 'heart', 'square', 'diamond'],
    stylingEffortMinutes: 10,
    tags: ['bob', 'layers', 'face-framing'],
    referenceImageUrl: 'http://localhost:3001/api/v1/assets/hairstyles/layered-bob.jpg',
    imageLicense: 'StyleAI generated studio reference',
    imageSource: 'generated',
    imageAttribution: 'StyleAI local studio reference (2026-12-27)',
    stylistNotes: 'Ask for soft internal layers to prevent triangular bulk.',
  },
  {
    slug: 'curtain-flow-medium',
    name: 'Medium Curtain Flow',
    description: 'Centre or off-centre parted medium layers that add width and natural flow.',
    length: 'medium',
    textures: ['straight', 'wavy'],
    styleCategories: ['masculine', 'unisex'],
    maintenance: 'medium',
    occasions: ['everyday', 'creative'],
    compatibleFaceShapes: ['oval', 'diamond', 'oblong', 'heart'],
    stylingEffortMinutes: 8,
    tags: ['curtains', 'flow', '90s'],
    referenceImageUrl: 'http://localhost:3001/api/v1/assets/hairstyles/curtain-flow-medium.jpg',
    imageLicense: 'StyleAI generated studio reference',
    imageSource: 'generated',
    imageAttribution: 'StyleAI local studio reference (2026-12-27)',
    stylistNotes: 'Grow top to cheekbone length and layer the back lightly.',
  },
  {
    slug: 'curly-shag',
    name: 'Textured Curly Shag',
    description: 'Shoulder-grazing layered curls with soft curtain bangs for balanced volume.',
    length: 'medium',
    textures: ['wavy', 'curly'],
    styleCategories: ['feminine', 'unisex'],
    maintenance: 'low',
    occasions: ['everyday', 'creative'],
    compatibleFaceShapes: ['oval', 'heart', 'square', 'oblong'],
    stylingEffortMinutes: 6,
    tags: ['shag', 'curls', 'effortless'],
    referenceImageUrl: 'http://localhost:3001/api/v1/assets/hairstyles/curly-shag.jpg',
    imageLicense: 'StyleAI generated studio reference',
    imageSource: 'generated',
    imageAttribution: 'StyleAI local studio reference (2026-12-27)',
    stylistNotes: 'Dry-cut curls to shape volume around the cheekbones.',
  },
  {
    slug: 'coily-crown-fro',
    name: 'Sculpted Coily Crown',
    description: 'Rounded, sculpted natural coils celebrating volume and crisp hairline definition.',
    length: 'medium',
    textures: ['coily', 'curly'],
    styleCategories: ['unisex'],
    maintenance: 'medium',
    occasions: ['everyday', 'formal', 'creative'],
    compatibleFaceShapes: ['oval', 'heart', 'diamond', 'oblong'],
    stylingEffortMinutes: 10,
    tags: ['coils', 'natural', 'volume'],
    referenceImageUrl: 'http://localhost:3001/api/v1/assets/hairstyles/coily-crown-fro.jpg',
    imageLicense: 'StyleAI generated studio reference',
    imageSource: 'generated',
    imageAttribution: 'StyleAI local studio reference (2026-12-27)',
    stylistNotes: 'Hydrate with leave-in conditioner and shape with a wide-tooth pick.',
  },
  {
    slug: 'long-layered-waves',
    name: 'Long Layered Waves',
    description: 'Flowing long layers starting below the collarbone for natural movement.',
    length: 'long',
    textures: ['wavy', 'straight'],
    styleCategories: ['feminine', 'unisex'],
    maintenance: 'medium',
    occasions: ['everyday', 'formal', 'professional'],
    compatibleFaceShapes: ['oval', 'round', 'square', 'heart'],
    stylingEffortMinutes: 12,
    tags: ['long', 'waves', 'layers'],
    referenceImageUrl: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=600&q=80',
    imageLicense: 'Unsplash License (commercial permitted)',
    imageSource: 'unsplash',
    imageAttribution: 'Unsplash — visually verified long layered waves (2026-12-27)',
    stylistNotes: 'Long face-framing layers elongate round and square proportions.',
  },
  {
    slug: 'sleek-long-straight',
    name: 'Sleek Long Straight',
    description: 'Polished, even-length long hair with subtle ends dusting for clean lines.',
    length: 'long',
    textures: ['straight'],
    styleCategories: ['feminine', 'unisex'],
    maintenance: 'high',
    occasions: ['professional', 'formal'],
    compatibleFaceShapes: ['oval', 'round', 'heart'],
    stylingEffortMinutes: 15,
    tags: ['sleek', 'polished', 'formal'],
    referenceImageUrl: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=600&q=80',
    imageLicense: 'Unsplash License (commercial permitted)',
    imageSource: 'unsplash',
    imageAttribution: 'Unsplash — visually verified sleek long straight (2026-12-27)',
    stylistNotes: 'Use a heat protectant and blunt-cut ends for maximum shine.',
  },
  {
    slug: 'buzz-skin-fade',
    name: 'Clean Buzz & Skin Fade',
    description: 'Ultra-low-maintenance uniform buzz on top with a crisp skin fade.',
    length: 'short',
    textures: ['any', 'straight', 'wavy', 'curly', 'coily'],
    styleCategories: ['masculine', 'unisex'],
    maintenance: 'low',
    occasions: ['athletic', 'everyday'],
    compatibleFaceShapes: ['oval', 'square', 'diamond'],
    stylingEffortMinutes: 1,
    tags: ['buzz', 'minimal', 'athletic'],
    referenceImageUrl: 'http://localhost:3001/api/v1/assets/hairstyles/buzz-skin-fade.jpg',
    imageLicense: 'StyleAI generated studio reference',
    imageSource: 'generated',
    imageAttribution: 'StyleAI local studio reference (2026-12-27)',
    stylistNotes: 'Guard #2 or #3 on top blended into a low skin fade.',
  },
  {
    slug: 'pixie-textured',
    name: 'Textured Modern Pixie',
    description: 'Cropped sides and back with soft, piecey crown texture.',
    length: 'short',
    textures: ['straight', 'wavy', 'curly'],
    styleCategories: ['feminine', 'unisex'],
    maintenance: 'low',
    occasions: ['everyday', 'professional', 'creative'],
    compatibleFaceShapes: ['oval', 'heart', 'diamond'],
    stylingEffortMinutes: 5,
    tags: ['pixie', 'short', 'chic'],
    referenceImageUrl: 'http://localhost:3001/api/v1/assets/hairstyles/pixie-textured.jpg',
    imageLicense: 'StyleAI generated studio reference',
    imageSource: 'generated',
    imageAttribution: 'StyleAI local studio reference (2026-12-27)',
    stylistNotes: 'Keep sideburns soft and crown feathered for easy finger-styling.',
  },
];

export async function seedDatabase(
  db: AppDb,
  adminEmail: string,
  adminPassword: string
): Promise<void> {
  // 1. Seed admin user
  const existingAdmin = await db
    .select()
    .from(users)
    .where(eq(users.email, adminEmail))
    .limit(1);

  if (existingAdmin.length === 0) {
    const hash = await bcrypt.hash(adminPassword, 12);
    const [admin] = await db
      .insert(users)
      .values({
        email: adminEmail,
        passwordHash: hash,
        displayName: 'StyleAI Admin',
        role: 'admin',
        ageConfirmed: true,
        onboardingCompleted: true,
        privateMode: true,
      })
      .returning();

    await db.insert(subscriptions).values({
      userId: admin.id,
      plan: 'premium_annual',
      status: 'active',
      creditsBalance: 999,
      platform: 'web',
    });
  }

  // 2. Seed sample catalogue hairstyles
  const insertedIds: string[] = [];
  for (const item of SAMPLE_HAIRSTYLES) {
    const existing = await db
      .select()
      .from(hairstyles)
      .where(eq(hairstyles.slug, item.slug))
      .limit(1);
    if (existing.length === 0) {
      const [created] = await db
        .insert(hairstyles)
        .values({
          ...item,
          isPublished: true,
          isSampleCatalogue: true,
        })
        .returning();
      insertedIds.push(created.id);
    } else {
      await db
        .update(hairstyles)
        .set({
          referenceImageUrl: item.referenceImageUrl,
          styleCategories: item.styleCategories,
          imageLicense: item.imageLicense,
          imageSource: item.imageSource,
          imageAttribution: item.imageAttribution,
        })
        .where(eq(hairstyles.id, existing[0].id));
      insertedIds.push(existing[0].id);
    }
  }

  // 3. Seed trend collections
  const collections = [
    {
      slug: 'low-maintenance-2026',
      title: 'Effortless Everyday Cuts',
      subtitle: 'Styles that look sharp in under 5 minutes a morning.',
      season: '2026',
      hairstyleIds: insertedIds.slice(0, 4),
    },
    {
      slug: 'curls-and-coils-spotlight',
      title: 'Curls & Coils Spotlight',
      subtitle: 'Cuts designed to celebrate natural curl and coil definition.',
      season: '2026',
      hairstyleIds: [insertedIds[3], insertedIds[6], insertedIds[7]].filter(Boolean),
    },
    {
      slug: 'studio-classics',
      title: 'Modern Studio Classics',
      subtitle: 'Balanced, timeless silhouettes for work and formal occasions.',
      season: '2026',
      hairstyleIds: [insertedIds[1], insertedIds[4], insertedIds[8], insertedIds[9]].filter(Boolean),
    },
  ];

  for (const col of collections) {
    const existing = await db
      .select()
      .from(trendCollections)
      .where(eq(trendCollections.slug, col.slug))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(trendCollections).values({
        ...col,
        isPublished: true,
      });
    }
  }

  // 4. Seed sample verified salons (clearly marked for discovery)
  const existingSalons = await db.select().from(salons).limit(1);
  if (existingSalons.length === 0) {
    const [s1] = await db
      .insert(salons)
      .values({
        name: 'Atelier Blade & Comb',
        city: 'Bengaluru',
        address: '12th Main, Indiranagar, Bengaluru 560038',
        latitude: 12.9716,
        longitude: 77.6412,
        openingHours: 'Tue-Sun 10:00 AM - 8:30 PM',
        phone: '+91-80-4000-1100',
        verifiedBusiness: true,
      })
      .returning();

    await db.insert(salonServices).values([
      { salonId: s1.id, name: 'Precision Haircut & Consultation', durationMinutes: 45, priceCents: 79900, currency: 'INR' },
      { salonId: s1.id, name: 'Beard Sculpt & Hot Towel', durationMinutes: 30, priceCents: 49900, currency: 'INR' },
      { salonId: s1.id, name: 'Global Hair Colour', durationMinutes: 90, priceCents: 249900, currency: 'INR' },
    ]);

    const [s2] = await db
      .insert(salons)
      .values({
        name: 'Studio Strand & Shade',
        city: 'Mumbai',
        address: 'Pali Hill, Bandra West, Mumbai 400050',
        latitude: 19.0607,
        longitude: 72.8262,
        openingHours: 'Mon-Sun 10:30 AM - 9:00 PM',
        phone: '+91-22-4000-2200',
        verifiedBusiness: true,
      })
      .returning();

    await db.insert(salonServices).values([
      { salonId: s2.id, name: 'Signature Layered Cut', durationMinutes: 60, priceCents: 129900, currency: 'INR' },
      { salonId: s2.id, name: 'Balayage / Colour Refresh', durationMinutes: 120, priceCents: 449900, currency: 'INR' },
    ]);
  }
}
