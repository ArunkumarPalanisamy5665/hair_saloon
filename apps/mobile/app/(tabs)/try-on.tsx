import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import {
  BeardStyle,
  HairColourPreset,
  Hairstyle,
  RecommendationItem,
  TryOnJobResponse,
} from '@styleai/shared-types';
import {
  BottomSheetModal,
  Card,
  PillBadge,
  PrimaryButton,
  StateBanner,
} from '../../src/components/ui';
import { usePortraitPicker } from '../../src/hooks/usePortraitPicker';
import { apiClient } from '../../src/services/api';
import { useAuthStore } from '../../src/state/auth-store';
import { colors, radius, spacing } from '../../src/theme/tokens';

type StudioMode = 'hairstyle' | 'hair_colour' | 'beard';

export default function TryOnScreen() {
  const qc = useQueryClient();
  const {
    user,
    activeSourceAssetId,
    activeSourcePreviewUri,
    activeFaceShape,
    selectedTryOnHairstyleId,
    setSelectedTryOnHairstyleId,
  } = useAuthStore();
  const { pickAndProcess, loading: pickingPhoto, step: pickStep, error: pickError } = usePortraitPicker();

  const [mode, setMode] = useState<StudioMode>('hairstyle');
  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(selectedTryOnHairstyleId);
  const [selectedColourHex, setSelectedColourHex] = useState<string>('#6F3E28');
  const [colourIntensity, setColourIntensity] = useState<number>(0.65);
  const [selectedBeardSlug, setSelectedBeardSlug] = useState<string>('short-boxed-beard');
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    if (selectedTryOnHairstyleId) {
      setSelectedStyleId(selectedTryOnHairstyleId);
      setMode('hairstyle');
    }
  }, [selectedTryOnHairstyleId]);

  const recsQuery = useQuery({
    queryKey: ['tryon-recs', activeFaceShape],
    queryFn: () =>
      apiClient.post<{ items: RecommendationItem[] }>('/recommendations', {
        faceShape: (activeFaceShape as 'oval') ?? undefined,
        limit: 10,
      }),
    enabled: !!user,
  });

  const catalogueFallbackQuery = useQuery({
    queryKey: ['tryon-catalogue'],
    queryFn: () => apiClient.get<{ items: Hairstyle[] }>('/hairstyles?limit=10'),
    enabled: !user,
  });

  const coloursQuery = useQuery({
    queryKey: ['colour-presets'],
    queryFn: () => apiClient.get<{ items: HairColourPreset[] }>('/try-ons/presets/colours'),
  });

  const beardsQuery = useQuery({
    queryKey: ['beard-presets'],
    queryFn: () => apiClient.get<{ items: BeardStyle[] }>('/try-ons/presets/beards'),
  });

  const historyQuery = useQuery({
    queryKey: ['tryon-history'],
    queryFn: () => apiClient.get<{ items: TryOnJobResponse[] }>('/try-ons'),
    enabled: !!user,
  });

  const jobQuery = useQuery({
    queryKey: ['tryon-job', activeJobId],
    queryFn: () => apiClient.get<TryOnJobResponse>(`/try-ons/${activeJobId}`),
    enabled: !!activeJobId,
    refetchInterval: (query) => {
      const st = query.state.data?.status;
      return st === 'succeeded' || st === 'failed' || st === 'cancelled' ? false : 1200;
    },
  });

  const submitTryOn = useMutation({
    mutationFn: () =>
      apiClient.post<TryOnJobResponse>('/try-ons', {
        sourceAssetId: activeSourceAssetId,
        type: mode,
        hairstyleId: mode === 'hairstyle' ? selectedStyleId ?? undefined : undefined,
        hairColourHex: mode === 'hair_colour' ? selectedColourHex : undefined,
        colourIntensity: mode === 'hair_colour' ? colourIntensity : undefined,
        beardStyleSlug: mode === 'beard' ? selectedBeardSlug : undefined,
        idempotencyKey: `mob-${Date.now()}-${mode}`,
      }),
    onSuccess: (job) => {
      setActiveJobId(job.id);
      setShowOriginal(false);
      setSaveMessage(null);
      qc.invalidateQueries({ queryKey: ['subscription-me'] });
      qc.invalidateQueries({ queryKey: ['tryon-history'] });
    },
  });

  const saveLookMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/saved-looks', {
        title: `AI ${mode.replace('_', ' ')} Look`,
        collectionName: 'Favourites',
        hairstyleId: selectedStyleId ?? undefined,
        tryOnJobId: activeJobId ?? undefined,
      }),
    onSuccess: () => {
      setSaveMessage('Saved to your Profile → Saved Looks!');
      qc.invalidateQueries({ queryKey: ['saved-looks'] });
    },
  });

  const deleteJobMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/try-ons/${id}`),
    onSuccess: () => {
      setActiveJobId(null);
      qc.invalidateQueries({ queryKey: ['tryon-history'] });
    },
  });

  const handlePickPhoto = async (source: 'camera' | 'library') => {
    setPhotoSheetOpen(false);
    await pickAndProcess(source, { runFaceAnalysis: true });
    void qc.invalidateQueries({ queryKey: ['tryon-recs'] });
  };

  const styleOptions = user
    ? (recsQuery.data?.items ?? []).map((r) => ({ style: r.hairstyle, reasons: r.reasons }))
    : (catalogueFallbackQuery.data?.items ?? []).map((s) => ({ style: s, reasons: [] as string[] }));

  const currentJob = jobQuery.data;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <PillBadge label="AI Virtual Try-On Studio" tone="primary" />
      <Text style={styles.title}>Experiment with Your Look</Text>

      <Card style={styles.portraitBar}>
        {activeSourcePreviewUri && (
          <Image
            source={{ uri: activeSourcePreviewUri }}
            style={styles.miniThumb}
            contentFit="cover"
          />
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.styleName}>
            {activeSourceAssetId ? 'Portrait Ready ✓' : 'No Portrait Selected'}
          </Text>
          <Text style={styles.muted}>
            {activeFaceShape
              ? `Detected shape: ${activeFaceShape}`
              : 'Select or capture a clear front-facing photo'}
          </Text>
        </View>
        <PrimaryButton
          title={activeSourceAssetId ? 'Change Photo' : 'Add Photo'}
          variant="outline"
          onPress={() => setPhotoSheetOpen(true)}
          loading={pickingPhoto}
        />
      </Card>

      {pickStep && <StateBanner type="info" message={pickStep} />}
      {pickError && <StateBanner type="error" message={pickError} />}

      <View style={styles.modeTabs}>
        {(['hairstyle', 'hair_colour', 'beard'] as StudioMode[]).map((m) => (
          <Pressable
            key={m}
            onPress={() => setMode(m)}
            style={[styles.modeTab, mode === m && styles.modeTabActive]}
          >
            <Text style={[styles.modeText, mode === m && styles.modeTextActive]}>
              {m === 'hair_colour' ? 'Hair Colour' : m === 'beard' ? 'Beard Studio' : 'Hairstyle'}
            </Text>
          </Pressable>
        ))}
      </View>

      {mode === 'hairstyle' && (
        <View style={{ gap: 10 }}>
          <Text style={styles.sectionTitle}>
            {activeFaceShape ? `Ranked for ${activeFaceShape} face` : 'Select a Hairstyle'}
          </Text>
          {styleOptions.map(({ style, reasons }) => (
            <Pressable
              key={style.id}
              onPress={() => {
                setSelectedStyleId(style.id);
                setSelectedTryOnHairstyleId(style.id);
              }}
            >
              <Card style={selectedStyleId === style.id ? styles.selectedCard : undefined}>
                <View style={styles.styleRow}>
                  <Image
                    source={{ uri: style.referenceImageUrl }}
                    style={styles.miniThumb}
                    contentFit="cover"
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.styleName}>{style.name}</Text>
                    <Text style={styles.muted}>
                      {style.length} • {style.maintenance} • {style.stylingEffortMinutes}m
                    </Text>
                    {reasons[0] && <Text style={styles.reasonText}>{reasons[0]}</Text>}
                  </View>
                </View>
              </Card>
            </Pressable>
          ))}
        </View>
      )}

      {mode === 'hair_colour' && (
        <Card style={{ gap: 12 }}>
          <Text style={styles.sectionTitle}>Hair-Colour Studio</Text>
          <View style={styles.swatchGrid}>
            {(coloursQuery.data?.items ?? []).map((c) => (
              <Pressable
                key={c.id}
                onPress={() => setSelectedColourHex(c.hex)}
                style={[styles.swatchItem, selectedColourHex === c.hex && styles.swatchActive]}
              >
                <View style={[styles.swatchDot, { backgroundColor: c.hex }]} />
                <Text style={styles.swatchLabel}>{c.name}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.muted}>Intensity: {Math.round(colourIntensity * 100)}%</Text>
          <View style={styles.modeTabs}>
            {[0.25, 0.5, 0.65, 0.85, 1.0].map((val) => (
              <Pressable
                key={val}
                onPress={() => setColourIntensity(val)}
                style={[
                  styles.modeTab,
                  Math.abs(colourIntensity - val) < 0.05 && styles.modeTabActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeText,
                    Math.abs(colourIntensity - val) < 0.05 && styles.modeTextActive,
                  ]}
                >
                  {Math.round(val * 100)}%
                </Text>
              </Pressable>
            ))}
          </View>
          <StateBanner
            type="info"
            message="Screen colour and real hair-dye outcomes can differ based on natural base tone and lighting."
          />
        </Card>
      )}

      {mode === 'beard' && (
        <View style={{ gap: 10 }}>
          <Text style={styles.sectionTitle}>Beard & Facial-Hair Studio</Text>
          {(beardsQuery.data?.items ?? []).map((b) => (
            <Pressable key={b.slug} onPress={() => setSelectedBeardSlug(b.slug)}>
              <Card style={selectedBeardSlug === b.slug ? styles.selectedCard : undefined}>
                <Text style={styles.styleName}>{b.name}</Text>
                <Text style={styles.muted}>
                  {b.description} ({b.maintenance} upkeep)
                </Text>
              </Card>
            </Pressable>
          ))}
        </View>
      )}

      <View style={{ marginTop: spacing.md, gap: 8 }}>
        <StateBanner
          type="info"
          message="Virtual try-on is coming soon. Browse hairstyle references above — no credits are deducted."
        />
        <PrimaryButton
          title="Try-On Coming Soon"
          onPress={() => {}}
          disabled
        />
      </View>

      {submitTryOn.isError && (
        <StateBanner
          type="error"
          message={submitTryOn.error instanceof Error ? submitTryOn.error.message : 'Failed to queue job'}
        />
      )}

      {currentJob && (
        <Card style={{ marginTop: spacing.md, gap: 10, borderColor: colors.borderAccent }}>
          <View style={styles.badgeRow}>
            <PillBadge label={currentJob.aiLabel} tone="gold" />
            <PillBadge label={currentJob.status} tone={currentJob.status === 'succeeded' ? 'success' : 'neutral'} />
          </View>

          {currentJob.status === 'failed' && (
            <StateBanner
              type="error"
              message={currentJob.errorMessage ?? 'Generation failed; your credit was refunded.'}
            />
          )}

          {currentJob.status === 'succeeded' && currentJob.resultImageUrl && (
            <>
              <Image
                source={{
                  uri: showOriginal
                    ? currentJob.sourceImageUrl ?? currentJob.resultImageUrl
                    : currentJob.resultImageUrl,
                }}
                style={styles.resultImg}
                contentFit="cover"
              />
              {currentJob.modelName && (
                <Text style={styles.muted}>
                  Engine: {currentJob.modelName}
                  {currentJob.processingMs ? ` • ${currentJob.processingMs}ms` : ''}
                </Text>
              )}
              {saveMessage && <StateBanner type="success" message={saveMessage} />}
              <View style={styles.btnRow}>
                <View style={{ flex: 1 }}>
                  <PrimaryButton
                    title={showOriginal ? 'Show AI Result' : 'Compare Original'}
                    variant="secondary"
                    onPress={() => setShowOriginal((v) => !v)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <PrimaryButton
                    title={saveLookMutation.isSuccess ? 'Saved ✓' : 'Save Look'}
                    onPress={() => saveLookMutation.mutate()}
                  />
                </View>
              </View>
              <PrimaryButton
                title="Delete Result"
                variant="danger"
                onPress={() => deleteJobMutation.mutate(currentJob.id)}
              />
            </>
          )}
        </Card>
      )}

      {(historyQuery.data?.items?.length ?? 0) > 0 && (
        <View style={{ marginTop: spacing.lg, gap: 8 }}>
          <Text style={styles.sectionTitle}>Recent Try-On Results</Text>
          {historyQuery.data!.items.slice(0, 4).map((j) => (
            <Pressable key={j.id} onPress={() => setActiveJobId(j.id)}>
              <Card style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View>
                  <Text style={styles.styleName}>{j.type.replace('_', ' ').toUpperCase()}</Text>
                  <Text style={styles.muted}>{j.processingMs ? `${j.processingMs}ms` : j.status}</Text>
                </View>
                <PillBadge label={j.status} tone={j.status === 'succeeded' ? 'success' : 'neutral'} />
              </Card>
            </Pressable>
          ))}
        </View>
      )}

      <BottomSheetModal
        visible={photoSheetOpen}
        onClose={() => setPhotoSheetOpen(false)}
        title="Choose Portrait Source"
      >
        <View style={{ gap: 12 }}>
          <StateBanner
            type="info"
            message="To generate realistic hairstyle previews, your photo is sent securely to a third-party AI provider (fal.ai) with short-lived processing and payload storage disabled. Results are saved to your private account and never used for AI model training."
          />
          <PrimaryButton title="Take a Selfie with Camera" onPress={() => handlePickPhoto('camera')} />
          <PrimaryButton
            title="Select from Photo Library"
            variant="secondary"
            onPress={() => handlePickPhoto('library')}
          />
        </View>
      </BottomSheetModal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 40 },
  title: { fontSize: 23, fontWeight: '800', color: colors.text, marginTop: 8, marginBottom: spacing.sm },
  portraitBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: spacing.md,
    borderColor: colors.borderAccent,
  },
  modeTabs: { flexDirection: 'row', gap: 8, marginBottom: spacing.md },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  modeTabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  modeText: { color: colors.textMuted, fontWeight: '700', fontSize: 12 },
  modeTextActive: { color: '#fff' },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text, marginBottom: 4 },
  selectedCard: { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.surfaceElevated },
  styleRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  miniThumb: { width: 58, height: 58, borderRadius: radius.sm },
  styleName: { color: colors.text, fontWeight: '700', fontSize: 15 },
  muted: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  reasonText: { color: colors.primaryLight, fontSize: 12, marginTop: 4 },
  swatchGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatchItem: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  swatchActive: { borderColor: colors.primary, backgroundColor: colors.surfaceElevated },
  swatchDot: { width: 22, height: 22, borderRadius: 11 },
  swatchLabel: { color: colors.text, fontSize: 12, fontWeight: '600' },
  badgeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  resultImg: { width: '100%', height: 320, borderRadius: radius.md },
  btnRow: { flexDirection: 'row', gap: 10 },
});
