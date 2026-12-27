import { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { FaceAnalysisResponse } from '@styleai/shared-types';
import { apiClient, uploadPortraitToApi } from '../services/api';
import { useAuthStore } from '../state/auth-store';

export function usePortraitPicker() {
  const { user, setActiveSourceAsset, setActiveFaceShape } = useAuthStore();
  const [step, setStep] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickAndProcess = async (
    source: 'camera' | 'library',
    options: { runFaceAnalysis?: boolean; consentConfirmed?: boolean } = { runFaceAnalysis: true }
  ): Promise<{ uri: string; assetId: string; analysis?: FaceAnalysisResponse } | null> => {
    if (!user) {
      setError('Please sign in to upload and analyse portraits privately.');
      return null;
    }
    if (!options.consentConfirmed) {
      setError('Please tap Agree to face-processing consent before uploading a photo.');
      return null;
    }

    setError(null);
    setLoading(true);
    setStep('Checking permissions...');

    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setError('Camera permission is required. Enable it in Android/iOS Settings or choose a photo from your library.');
          return null;
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setError('Photo library permission is required to select a portrait.');
          return null;
        }
      }

      setStep(source === 'camera' ? 'Opening camera...' : 'Opening photo library...');

      const pickerResult =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              allowsEditing: false,
              quality: 0.8,
              base64: true,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsEditing: false,
              quality: 0.8,
              base64: true,
            });

      if (pickerResult.canceled || !pickerResult.assets?.[0]) {
        return null;
      }

      const asset = pickerResult.assets[0];
      setStep('Recording your face-processing consent...');
      await apiClient.post('/users/me/consents', {
        consentType: 'face_processing',
        granted: true,
        version: '1.2',
      });

      const normalizedMime: 'image/jpeg' | 'image/png' | 'image/webp' =
        asset.mimeType === 'image/png' || asset.mimeType === 'image/webp'
          ? asset.mimeType
          : 'image/jpeg';

      setStep('Uploading portrait securely...');
      const uploaded = await uploadPortraitToApi(
        'face_analysis',
        asset.uri,
        normalizedMime,
        asset.base64
      );
      setActiveSourceAsset(uploaded.assetId, asset.uri);

      if (!options.runFaceAnalysis) {
        return { uri: asset.uri, assetId: uploaded.assetId };
      }

      setStep('Running MediaPipe 478-landmark face analysis...');
      const analysis = await apiClient.post<FaceAnalysisResponse>('/face-analyses', {
        assetId: uploaded.assetId,
      });

      if (analysis.faceShape && analysis.faceShape !== 'undetermined') {
        setActiveFaceShape(analysis.faceShape);
      }

      return { uri: asset.uri, assetId: uploaded.assetId, analysis };
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to process portrait');
      return null;
    } finally {
      setLoading(false);
      setStep(null);
    }
  };

  return { pickAndProcess, loading, step, error, clearError: () => setError(null) };
}
