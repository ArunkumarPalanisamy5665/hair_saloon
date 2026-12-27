import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { TryOnJobResponse } from '@styleai/shared-types';
import { apiClient, resolveMediaUrl, uploadPortraitToApi } from '../services/api';
import { showRewardedAdGate } from '../services/rewarded-ad';
import { colors, radius, spacing } from '../theme/tokens';
import { BeforeAfterSlider } from './BeforeAfterSlider';
import { PillBadge, PrimaryButton, StateBanner } from './ui';

interface CopyStyleSheetProps {
  visible: boolean;
  onClose: () => void;
  userPhotoUri: string | null;
  userAssetId?: string | null;
  useAiProvider?: boolean;
  onPickUserPhoto: () => void;
  onJobCompleted?: (job: TryOnJobResponse) => void;
}

export function CopyStyleSheet({
  visible,
  onClose,
  userPhotoUri,
  userAssetId,
  useAiProvider = false,
  onPickUserPhoto,
  onJobCompleted,
}: CopyStyleSheetProps) {
  const [refUri, setRefUri] = useState<string | null>(null);
  const [refBase64, setRefBase64] = useState<string | null>(null);
  const [refMime, setRefMime] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultJob, setResultJob] = useState<TryOnJobResponse | null>(null);
  const [sliderDragging, setSliderDragging] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const pickReference = async () => {
    setError(null);
    setResultJob(null);
    setSavedNotice(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Photo library permission is required to choose a reference hairstyle.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.65,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      const asset = res.assets[0];
      setRefUri(asset.uri);
      setRefBase64(asset.base64 ?? null);
      setRefMime(
        asset.mimeType === 'image/png' || asset.mimeType === 'image/webp'
          ? asset.mimeType
          : 'image/jpeg'
      );
    }
  };

  const pollJob = async (jobId: string): Promise<TryOnJobResponse> => {
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 1200));
      const job = await apiClient.get<TryOnJobResponse>(`/try-ons/${jobId}`);
      if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled') {
        return job;
      }
      setStatusText(`Applying reference hairstyle (${job.status})...`);
    }
    throw new Error('Preview timed out. Please check Recent Results in Try-On.');
  };

  const handleGenerate = async () => {
    if (!userAssetId) {
      setError('Select your photo first so we can apply the reference style to it.');
      return;
    }
    if (!refUri) {
      setError('Upload a reference hairstyle photo first.');
      return;
    }
    setError(null);
    setResultJob(null);
    setSavedNotice(null);
    setBusy(true);
    let currentStep = 'uploading reference photo';
    try {
      setStatusText('Loading sponsor video...');
      await showRewardedAdGate();

      setStatusText('Uploading reference hairstyle securely...');
      const uploadedRef = await uploadPortraitToApi('try_on_source', refUri, refMime, refBase64);

      currentStep = 'queueing hairstyle transfer';
      setStatusText('Queueing hairstyle transfer...');
      const created = await apiClient.post<TryOnJobResponse>('/try-ons', {
        sourceAssetId: userAssetId,
        type: 'hairstyle',
        referenceAssetId: uploadedRef.assetId,
        useAiProvider,
        idempotencyKey: `ref-${Date.now()}-${uploadedRef.assetId.slice(0, 8)}`,
      });

      currentStep = 'waiting for preview result';
      const finished =
        created.status === 'succeeded' || created.status === 'failed'
          ? created
          : await pollJob(created.id);

      if (finished.status !== 'succeeded' || !finished.resultImageUrl) {
        throw new Error(finished.errorMessage ?? 'Reference transfer failed; credit refunded.');
      }

      setResultJob(finished);
      onJobCompleted?.(finished);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to generate reference preview';
      setError(msg === 'Network request failed' ? `Network error while ${currentStep}. Check that the API server is running and reachable.` : msg);
    } finally {
      setBusy(false);
      setStatusText(null);
    }
  };

  const handleSaveLook = async () => {
    if (!resultJob) return;
    try {
      await apiClient.post('/saved-looks', {
        title: 'Custom Reference Look',
        collectionName: 'Favourites',
        tryOnJobId: resultJob.id,
      });
      setSavedNotice('Saved to Your Creations in Profile!');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save look');
    }
  };

  const canGenerate = !!userAssetId && !!refUri && !busy;

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <Pressable onPress={onClose} style={styles.backBtn}>
            <Text style={styles.backText}>‹ Back</Text>
          </Pressable>
          <Text style={styles.brand}>StyleAI</Text>
          <View style={{ width: 52 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          scrollEnabled={!sliderDragging}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.pairRow}>
            <View style={styles.slotCol}>
              <Text style={styles.slotLabel}>Your Photo</Text>
              <Pressable style={styles.slotCard} onPress={onPickUserPhoto} disabled={busy}>
                {userPhotoUri ? (
                  <Image source={{ uri: userPhotoUri }} style={styles.slotImg} contentFit="cover" />
                ) : (
                  <View style={styles.emptySlot}>
                    <Text style={styles.plus}>+</Text>
                    <Text style={styles.emptyText}>Select selfie</Text>
                  </View>
                )}
              </Pressable>
            </View>

            <View style={styles.slotCol}>
              <Text style={styles.slotLabel}>Reference Style</Text>
              <Pressable style={styles.slotCard} onPress={pickReference} disabled={busy}>
                {refUri ? (
                  <>
                    <Image source={{ uri: refUri }} style={styles.slotImg} contentFit="cover" />
                    <Pressable
                      style={styles.trashBtn}
                      onPress={() => {
                        setRefUri(null);
                        setRefBase64(null);
                        setResultJob(null);
                      }}
                    >
                      <Text style={styles.trashText}>✕</Text>
                    </Pressable>
                  </>
                ) : (
                  <View style={styles.emptySlot}>
                    <Text style={styles.plus}>+</Text>
                    <Text style={styles.emptyText}>Upload reference</Text>
                  </View>
                )}
              </Pressable>
            </View>
          </View>

          <Text style={styles.heading}>Upload your photo and a reference hairstyle</Text>
          <Text style={styles.sub}>
            Style transfer matches the look from your reference photo while preserving your face.
          </Text>

          {statusText && <StateBanner type="info" message={statusText} />}
          {error && <StateBanner type="error" message={error} />}
          {!statusText && !error && !resultJob && (
            <StateBanner
              type="info"
              message="Uses a single front-facing reference photo for best landmark alignment (1 Credit; refunded on failure)."
            />
          )}

          {resultJob && resultJob.resultImageUrl && (
            <View style={styles.resultBlock}>
              <View style={styles.badgeRow}>
                <PillBadge label={resultJob.aiLabel} tone="gold" />
                <PillBadge label="Ready" tone="success" />
              </View>
              <BeforeAfterSlider
                beforeUri={resolveMediaUrl(resultJob.sourceImageUrl ?? userPhotoUri) ?? ''}
                afterUri={resolveMediaUrl(resultJob.resultImageUrl) ?? ''}
                onGestureActiveChange={setSliderDragging}
              />
              {savedNotice && <StateBanner type="success" message={savedNotice} />}
              <View style={styles.actionRow}>
                <View style={{ flex: 1 }}>
                  <PrimaryButton title="Save Look" onPress={handleSaveLook} />
                </View>
                <View style={{ flex: 1 }}>
                  <PrimaryButton title="Done" variant="secondary" onPress={onClose} />
                </View>
              </View>
            </View>
          )}
        </ScrollView>

        <PrimaryButton
          title={resultJob ? 'Regenerate Preview (1 Credit)' : 'Generate Preview (1 Credit)'}
          onPress={handleGenerate}
          loading={busy}
          disabled={!canGenerate}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#07060B',
    padding: spacing.lg,
    paddingTop: 48,
    paddingBottom: 28,
    justifyContent: 'space-between',
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: { paddingVertical: 6, paddingRight: 10 },
  backText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  brand: { color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: 0.4 },
  scrollContent: { gap: 16, paddingBottom: 12 },
  pairRow: { flexDirection: 'row', gap: 14 },
  slotCol: { flex: 1, gap: 8 },
  slotLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  slotCard: {
    height: 190,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    position: 'relative',
  },
  slotImg: { width: '100%', height: '100%' },
  emptySlot: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 6 },
  plus: { color: colors.textMuted, fontSize: 28, fontWeight: '400' },
  emptyText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  trashBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(10,8,18,0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  trashText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  heading: { color: '#fff', fontSize: 19, fontWeight: '800', textAlign: 'center' },
  sub: { color: colors.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  resultBlock: { gap: 10, marginTop: 4 },
  badgeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  actionRow: { flexDirection: 'row', gap: 10 },
});
