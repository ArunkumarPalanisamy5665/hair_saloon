import * as FileSystem from 'expo-file-system';
import { StyleAiClient } from '@styleai/api-client';

const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

export const apiClient = new StyleAiClient(BASE_URL);

/**
 * Ensures signed media URLs returned by the API use the same reachable host
 * as EXPO_PUBLIC_API_URL (prevents blank images when API_PUBLIC_URL is localhost
 * vs LAN IP).
 */
export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('file://') || url.startsWith('content://') || url.startsWith('data:')) {
    return url;
  }
  try {
    const apiOrigin = new URL(apiClient.getBaseUrl()).origin;
    const parsed = new URL(url);
    if (
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
      parsed.origin !== apiOrigin
    ) {
      return `${apiOrigin}${parsed.pathname}${parsed.search}`;
    }
    return url;
  } catch {
    return url;
  }
}

export async function uploadPortraitToApi(
  purpose: 'face_analysis' | 'try_on_source' | 'progress_photo',
  uri: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg',
  base64Data?: string | null
): Promise<{ assetId: string; signedUrl: string }> {
  // Always read as base64 on native so Android OkHttp never fails with FormData "Network request failed"
  let payloadBase64 = base64Data ?? null;
  if (!payloadBase64) {
    payloadBase64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  }

  const approxBytes = Math.max(128, Math.ceil(payloadBase64.length * 0.75));
  const presign = await apiClient.post<{
    assetId: string;
    uploadUrl: string;
  }>('/uploads/presign', {
    purpose,
    mimeType,
    fileSizeBytes: approxBytes,
  });

  await apiClient.request(`/uploads/${presign.assetId}/content`, {
    method: 'PUT',
    body: JSON.stringify({ base64: payloadBase64 }),
  });

  const completed = await apiClient.post<{ assetId: string; signedUrl: string }>(
    '/uploads/complete',
    { assetId: presign.assetId }
  );

  return {
    assetId: completed.assetId,
    signedUrl: resolveMediaUrl(completed.signedUrl) ?? completed.signedUrl,
  };
}
