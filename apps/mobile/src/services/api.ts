import { StyleAiClient } from '@styleai/api-client';

const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

export const apiClient = new StyleAiClient(BASE_URL);

export async function uploadPortraitToApi(
  purpose: 'face_analysis' | 'try_on_source' | 'progress_photo',
  uri: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg',
  base64Data?: string | null
): Promise<{ assetId: string; signedUrl: string }> {
  const presign = await apiClient.post<{
    assetId: string;
    uploadUrl: string;
  }>('/uploads/presign', {
    purpose,
    mimeType,
    fileSizeBytes: base64Data ? Math.ceil(base64Data.length * 0.75) : 512000,
  });

  if (base64Data) {
    await apiClient.request(`/uploads/${presign.assetId}/content`, {
      method: 'PUT',
      body: JSON.stringify({ base64: base64Data }),
    });
  } else {
    const form = new FormData();
    form.append('file', {
      uri,
      name: `portrait.${mimeType === 'image/png' ? 'png' : 'jpg'}`,
      type: mimeType,
    } as unknown as Blob);
    await apiClient.request(`/uploads/${presign.assetId}/content`, {
      method: 'PUT',
      body: form,
    });
  }

  const completed = await apiClient.post<{ assetId: string; signedUrl: string }>(
    '/uploads/complete',
    { assetId: presign.assetId }
  );

  return { assetId: completed.assetId, signedUrl: completed.signedUrl };
}
