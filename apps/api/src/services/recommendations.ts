import { Hairstyle, RecommendationItem, RecommendationRequest } from '@styleai/shared-types';

/**
 * Deterministic, explainable hairstyle recommendation engine.
 * Ranks published catalogue styles using face-shape compatibility,
 * hair length, texture, maintenance tolerance, occasion, and exclusions.
 */
export function rankHairstyles(
  catalogue: Hairstyle[],
  input: RecommendationRequest
): RecommendationItem[] {
  const exclusions = new Set((input.exclusions ?? []).map((e) => e.toLowerCase()));

  const scored = catalogue
    .filter((h) => h.isPublished)
    .filter((h) => {
      const text = `${h.name} ${h.slug} ${h.tags.join(' ')}`.toLowerCase();
      for (const ex of exclusions) {
        if (ex && text.includes(ex)) return false;
      }
      return true;
    })
    .map((hairstyle) => {
      let score = 40;
      const reasons: string[] = [];

      if (input.faceShape && input.faceShape !== 'undetermined') {
        if (hairstyle.compatibleFaceShapes.includes(input.faceShape)) {
          score += 28;
          reasons.push(`Balances ${input.faceShape} facial proportions`);
        } else {
          score -= 5;
        }
      } else {
        score += 10;
        reasons.push('Versatile silhouette across face proportions');
      }

      if (input.stylePreference && input.stylePreference !== 'all') {
        const cats = hairstyle.styleCategories ?? ['unisex'];
        if (cats.includes(input.stylePreference)) {
          score += 14;
          reasons.push(`Matches your ${input.stylePreference} style preference`);
        } else if (cats.includes('unisex')) {
          score += 6;
          reasons.push('Unisex style option');
        } else {
          score -= 18;
        }
      }

      if (input.preferredLength) {
        if (hairstyle.length === input.preferredLength) {
          score += 15;
          reasons.push(`Matches your ${input.preferredLength} length preference`);
        }
      }

      if (input.hairTexture && input.hairTexture !== 'any') {
        if (
          hairstyle.textures.includes(input.hairTexture) ||
          hairstyle.textures.includes('any')
        ) {
          score += 10;
          reasons.push(`Works well with ${input.hairTexture} hair texture`);
        }
      }

      if (input.maintenanceTolerance) {
        if (hairstyle.maintenance === input.maintenanceTolerance) {
          score += 7;
          reasons.push(`Fits your ${input.maintenanceTolerance} maintenance preference`);
        } else if (
          input.maintenanceTolerance === 'low' &&
          hairstyle.maintenance === 'high'
        ) {
          score -= 10;
        }
      }

      if (input.occasion && hairstyle.occasions.includes(input.occasion)) {
        score += 8;
        reasons.push(`Suited for ${input.occasion} occasions`);
      }

      if (reasons.length === 0) {
        reasons.push(`Popular ${hairstyle.length} style with ${hairstyle.maintenance} upkeep`);
      }

      return {
        hairstyle,
        score: Math.max(0, Math.min(100, score)),
        reasons,
      };
    });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, input.limit ?? 10);
}
