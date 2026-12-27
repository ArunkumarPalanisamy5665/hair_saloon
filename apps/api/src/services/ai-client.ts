export interface AiFaceAnalysisResult {
  face_shape: string;
  quality_status: 'good' | 'acceptable' | 'poor';
  uncertainty_note: string;
  explanation: string;
  proportions: {
    face_length_px: number;
    forehead_width_px: number;
    cheekbone_width_px: number;
    jaw_width_px: number;
    length_to_width_ratio: number;
    forehead_to_jaw_ratio: number;
    cheekbone_to_jaw_ratio: number;
  } | null;
  quality_report: {
    passed: boolean;
    face_count: number;
    blur_score: number;
    brightness_score: number;
    face_area_ratio: number;
    yaw_degrees: number;
    pitch_degrees: number;
    roll_degrees: number;
    issues: string[];
    guidance: string | null;
  };
  model_version: string;
  processing_ms: number;
}

export interface AiTryOnResult {
  result_image_base64: string;
  model_name: string;
  model_version: string;
  processing_ms: number;
  ai_label: string;
}

export interface AiStickerResult {
  sticker_image_base64: string;
  mime_type: string;
  width: number;
  height: number;
  processing_ms: number;
}

export class AiServiceClient {
  constructor(
    private readonly baseUrl: string,
    private readonly internalKey: string
  ) {}

  async health(): Promise<{ status: string; device: string; diffusion_enabled: boolean }> {
    const res = await fetch(`${this.baseUrl}/health`);
    if (!res.ok) throw new Error(`AI service health check failed: ${res.status}`);
    return res.json() as Promise<{ status: string; device: string; diffusion_enabled: boolean }>;
  }

  async createSticker(params: {
    imageBuffer: Buffer;
    borderThickness: 'none' | 'thin' | 'thick';
    borderColorHex: string;
    caption?: string | null;
    outputFormat?: 'png' | 'webp';
  }): Promise<AiStickerResult> {
    const res = await fetch(`${this.baseUrl}/sticker`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Key': this.internalKey,
      },
      body: JSON.stringify({
        image_base64: params.imageBuffer.toString('base64'),
        border_thickness: params.borderThickness,
        border_color_hex: params.borderColorHex,
        caption: params.caption ?? undefined,
        output_format: params.outputFormat ?? 'png',
      }),
    });
    if (!res.ok) {
      let msg = `Sticker generation failed (${res.status})`;
      try {
        const body = (await res.json()) as { detail?: { message?: string } | string };
        if (typeof body.detail === 'string') msg = body.detail;
        else if (body.detail?.message) msg = body.detail.message;
      } catch {
        // ignore parse error
      }
      throw new Error(msg);
    }
    return res.json() as Promise<AiStickerResult>;
  }

  async analyzeFace(imageBuffer: Buffer): Promise<AiFaceAnalysisResult> {
    const res = await fetch(`${this.baseUrl}/analyze-face`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Key': this.internalKey,
      },
      body: JSON.stringify({ image_base64: imageBuffer.toString('base64') }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`AI analyze-face failed (${res.status}): ${text}`);
    }
    return res.json() as Promise<AiFaceAnalysisResult>;
  }

  async tryOn(params: {
    imageBuffer: Buffer;
    tryOnType: string;
    hairstyleSlug?: string | null;
    hairstyleName?: string | null;
    hairstyleDescription?: string | null;
    referenceImageBuffer?: Buffer | null;
    hairColourHex?: string | null;
    colourIntensity?: number;
    beardStyleSlug?: string | null;
    useAiProvider?: boolean;
  }): Promise<AiTryOnResult> {
    const res = await fetch(`${this.baseUrl}/try-on`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Key': this.internalKey,
      },
      body: JSON.stringify({
        image_base64: params.imageBuffer.toString('base64'),
        try_on_type: params.tryOnType,
        hairstyle_slug: params.hairstyleSlug ?? undefined,
        hairstyle_name: params.hairstyleName ?? undefined,
        hairstyle_description: params.hairstyleDescription ?? undefined,
        reference_image_base64: params.referenceImageBuffer
          ? params.referenceImageBuffer.toString('base64')
          : undefined,
        hair_colour_hex: params.hairColourHex ?? undefined,
        colour_intensity: params.colourIntensity ?? 0.65,
        beard_style_slug: params.beardStyleSlug ?? undefined,
        use_ai_provider: params.useAiProvider,
      }),
    });

    if (!res.ok) {
      let msg = `AI try-on failed (${res.status})`;
      try {
        const err = (await res.json()) as { detail?: { message?: string } | string };
        if (typeof err.detail === 'string') msg = err.detail;
        else if (err.detail?.message) msg = err.detail.message;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }

    return res.json() as Promise<AiTryOnResult>;
  }
}
