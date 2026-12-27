import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FaceAnalysisResponse,
  RecommendationItem,
  TryOnJobResponse,
} from '@styleai/shared-types';
import * as ImagePicker from 'expo-image-picker';
import {
  Interactive360Viewer,
  TurnaroundAngleDeg,
} from '../../src/components/Interactive360Viewer';
import {
  Card,
  PillBadge,
  PrimaryButton,
  StateBanner,
} from '../../src/components/ui';
import { usePortraitPicker } from '../../src/hooks/usePortraitPicker';
import { apiClient } from '../../src/services/api';
import { useAuthStore } from '../../src/state/auth-store';
import { colors, radius, spacing } from '../../src/theme/tokens';

type LengthFilter = 'all' | 'short' | 'medium' | 'long';
type StylePref = 'all' | 'masculine' | 'feminine' | 'unisex';
type TexturePref = 'any' | 'straight' | 'wavy' | 'curly' | 'coily';

export default function AnalyseScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const {
    user,
    activeSourceAssetId,
    activeSourcePreviewUri,
    activeFaceShape,
    setActiveSourceAsset,
    setActiveFaceShape,
    setSelectedTryOnHairstyleId,
  } = useAuthStore();
  const { pickAndProcess, loading, step, error } = usePortraitPicker();

  const [previewUri, setPreviewUri] = useState<string | null>(activeSourcePreviewUri);
  const [angleImages, setAngleImages] = useState<Partial<Record<TurnaroundAngleDeg, string>>>(
    activeSourcePreviewUri ? { 0: activeSourcePreviewUri } : {}
  );
  const [result, setResult] = useState<FaceAnalysisResponse | null>(null);
  const [lengthFilter, setLengthFilter] = useState<LengthFilter>('all');
  const [stylePref, setStylePref] = useState<StylePref>('all');
  const [hairType, setHairType] = useState<TexturePref>('any');
  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [appliedCache, setAppliedCache] = useState<Record<string, TryOnJobResponse>>({});
  const [showOriginal, setShowOriginal] = useState(false);
  const [fullModalOpen, setFullModalOpen] = useState(false);
  const [viewerDragging, setViewerDragging] = useState(false);
  const [tryOnError, setTryOnError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const effectiveShape =
    result?.faceShape && result.faceShape !== 'undetermined'
      ? result.faceShape
      : activeFaceShape;

  const historyQuery = useQuery({
    queryKey: ['face-analyses-history'],
    queryFn: () => apiClient.get<{ items: FaceAnalysisResponse[] }>('/face-analyses'),
    enabled: !!user,
  });

  const recsQuery = useQuery({
    queryKey: ['analyse-recs', effectiveShape, stylePref, hairType, lengthFilter],
    queryFn: () =>
      apiClient.post<{ items: RecommendationItem[] }>('/recommendations', {
        faceShape: (effectiveShape as 'oval') ?? undefined,
        stylePreference: stylePref,
        hairTexture: hairType,
        preferredLength: lengthFilter === 'all' ? undefined : lengthFilter,
        limit: 12,
      }),
    enabled: !!user && !!effectiveShape && !!activeSourceAssetId,
  });

  const jobQuery = useQuery({
    queryKey: ['analyse-tryon-job', activeJobId],
    queryFn: () => apiClient.get<TryOnJobResponse>(`/try-ons/${activeJobId}`),
    enabled: !!activeJobId,
    refetchInterval: (query) => {
      const st = query.state.data?.status;
      return st === 'succeeded' || st === 'failed' || st === 'cancelled' ? false : 1000;
    },
  });

  useEffect(() => {
    const job = jobQuery.data;
    if (!job) return;
    if (job.status === 'succeeded' && job.hairstyleId && job.resultImageUrl) {
      setAppliedCache((prev) => ({ ...prev, [job.hairstyleId!]: job }));
      setActiveJobId(null);
      setShowOriginal(false);
      void qc.invalidateQueries({ queryKey: ['subscription-me'] });
      void qc.invalidateQueries({ queryKey: ['tryon-history'] });
    } else if (job.status === 'failed') {
      setTryOnError(job.errorMessage ?? 'Could not apply hairstyle; your credit was refunded.');
      setActiveJobId(null);
    }
  }, [jobQuery.data, qc]);

  const applyStyleMutation = useMutation({
    mutationFn: (styleId: string) =>
      apiClient.post<TryOnJobResponse & { cached?: boolean }>('/try-ons', {
        sourceAssetId: activeSourceAssetId,
        type: 'hairstyle',
        hairstyleId: styleId,
        idempotencyKey: `analyse-${activeSourceAssetId}-${styleId}`,
      }),
    onSuccess: (job, styleId) => {
      setTryOnError(null);
      setSaveMessage(null);
      if (job.status === 'succeeded' && job.resultImageUrl) {
        setAppliedCache((prev) => ({ ...prev, [styleId]: job }));
        setActiveJobId(null);
        setShowOriginal(false);
      } else {
        setActiveJobId(job.id);
      }
      void qc.invalidateQueries({ queryKey: ['subscription-me'] });
    },
    onError: (err: unknown) => {
      setTryOnError(err instanceof Error ? err.message : 'Unable to apply hairstyle');
    },
  });

  const saveLookMutation = useMutation({
    mutationFn: () => {
      const job = selectedStyleId ? appliedCache[selectedStyleId] : undefined;
      return apiClient.post('/saved-looks', {
        title: `AI ${selectedStyleName ?? 'Hairstyle'} Look`,
        collectionName: 'Favourites',
        hairstyleId: selectedStyleId ?? undefined,
        tryOnJobId: job?.id ?? undefined,
      });
    },
    onSuccess: () => {
      setSaveMessage('Saved to your Profile → Saved Looks!');
      void qc.invalidateQueries({ queryKey: ['saved-looks'] });
    },
  });

  const handlePick = async (source: 'camera' | 'library') => {
    setResult(null);
    setSelectedStyleId(null);
    setActiveJobId(null);
    setAppliedCache({});
    setShowOriginal(false);
    setTryOnError(null);
    setSaveMessage(null);

    const out = await pickAndProcess(source, { runFaceAnalysis: true });
    if (out) {
      setPreviewUri(out.uri);
      setAngleImages({ 0: out.uri });
      setActiveSourceAsset(out.assetId, out.uri);
      if (out.analysis) {
        setResult(out.analysis);
        if (out.analysis.faceShape !== 'undetermined') {
          setActiveFaceShape(out.analysis.faceShape);
        }
        void qc.invalidateQueries({ queryKey: ['face-analyses-history'] });
        void qc.invalidateQueries({ queryKey: ['analyse-recs'] });
      }
    }
  };

  const handleCaptureAngle = async (deg: TurnaroundAngleDeg) => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setTryOnError('Camera permission is required to add side/back 360° angles.');
        return;
      }
      const picked = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.75,
      });
      if (!picked.canceled && picked.assets?.[0]?.uri) {
        setAngleImages((prev) => ({ ...prev, [deg]: picked.assets[0].uri }));
      }
    } catch (err: unknown) {
      setTryOnError(err instanceof Error ? err.message : 'Could not capture angle photo');
    }
  };

  const handleTapStyle = (styleId: string) => {
    setTryOnError(null);
    setSaveMessage(null);
    setSelectedStyleId(styleId);
    setSelectedTryOnHairstyleId(styleId);
  };

  const openTryOnStudio = () => {
    if (selectedStyleId) {
      setSelectedTryOnHairstyleId(selectedStyleId);
    }
    setFullModalOpen(false);
    router.push('/(tabs)/try-on');
  };

  const filteredRecs = (recsQuery.data?.items ?? []).filter((item) =>
    lengthFilter === 'all' ? true : item.hairstyle.length === lengthFilter
  );

  const currentAppliedJob = selectedStyleId ? appliedCache[selectedStyleId] : undefined;
  const selectedStyleName = (recsQuery.data?.items ?? []).find(
    (r) => r.hairstyle.id === selectedStyleId
  )?.hairstyle.name;

  const isGeneratingStyle =
    applyStyleMutation.isPending ||
    (!!activeJobId &&
      jobQuery.data?.status !== 'succeeded' &&
      jobQuery.data?.status !== 'failed');

  const displayedImageUri =
    !showOriginal && currentAppliedJob?.resultImageUrl
      ? currentAppliedJob.resultImageUrl
      : previewUri;

  const previewBadgeLabel =
    !showOriginal && currentAppliedJob?.resultImageUrl
      ? `${selectedStyleName ?? 'Applied'} • AI Preview`
      : result
        ? `${result.faceShape.toUpperCase()} FACE`
        : 'Scanned Portrait';

  const viewerAngleImages: Partial<Record<TurnaroundAngleDeg, string>> = displayedImageUri
    ? { ...angleImages, 0: displayedImageUri }
    : angleImages;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      scrollEnabled={!viewerDragging}
    >
      <PillBadge label="MediaPipe 478-Landmark AI" tone="primary" />
      <Text style={styles.title}>Face Scan & Proportion Analysis</Text>
      <Text style={styles.subtitle}>
        Capture or select a well-lit, front-facing solo portrait to scan your face shape and browse matching hairstyle references. Virtual try-on is coming soon.
      </Text>

      <View style={styles.btnRow}>
        <View style={{ flex: 1 }}>
          <PrimaryButton title="Use Camera" onPress={() => handlePick('camera')} loading={loading} />
        </View>
        <View style={{ flex: 1 }}>
          <PrimaryButton
            title="Choose Photo"
            variant="secondary"
            onPress={() => handlePick('library')}
            loading={loading}
          />
        </View>
      </View>

      {step && <StateBanner type="info" message={step} />}
      {error && <StateBanner type="error" message={error} />}

      {displayedImageUri && (
        <View style={{ gap: 10 }}>
          <Interactive360Viewer
            angleImages={viewerAngleImages}
            angleSources={
              !showOriginal && currentAppliedJob?.resultImageUrl
                ? { 0: 'ai_generated' }
                : { 0: 'captured' }
            }
            height={330}
            label={previewBadgeLabel}
            isGenerating={isGeneratingStyle}
            generatingLabel={`Applying ${selectedStyleName ?? 'hairstyle'}...`}
            onExpandPress={() => setFullModalOpen(true)}
            onCaptureAngle={handleCaptureAngle}
            onGestureActiveChange={setViewerDragging}
          />

          <View style={styles.actionRow}>
            {currentAppliedJob?.resultImageUrl && (
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  title={showOriginal ? 'Show Applied' : 'Compare Original'}
                  variant="secondary"
                  onPress={() => setShowOriginal((v) => !v)}
                />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <PrimaryButton
                title="Try-On Studio"
                variant="outline"
                onPress={openTryOnStudio}
              />
            </View>
          </View>

          {currentAppliedJob?.resultImageUrl && !showOriginal && (
            <Text style={styles.captionMuted}>
              Capture additional angles using the pills above to compare multiple views • AI try-on is currently coming soon
            </Text>
          )}
        </View>
      )}

      {tryOnError && (
        <View style={{ marginTop: 10 }}>
          <StateBanner type="error" message={tryOnError} />
        </View>
      )}

      {saveMessage && (
        <View style={{ marginTop: 10 }}>
          <StateBanner type="success" message={saveMessage} />
        </View>
      )}

      {activeSourceAssetId && effectiveShape && (
        <View style={{ marginTop: spacing.lg, gap: 10 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>
              Suitable for {effectiveShape.toUpperCase()} Face
            </Text>
            <PillBadge label={`${filteredRecs.length} styles`} tone="gold" />
          </View>

          <View style={styles.filterRow}>
            {(['all', 'short', 'medium', 'long'] as LengthFilter[]).map((len) => (
              <Pressable
                key={len}
                onPress={() => setLengthFilter(len)}
                style={[styles.filterChip, lengthFilter === len && styles.filterChipActive]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    lengthFilter === len && styles.filterChipTextActive,
                  ]}
                >
                  {len.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.qualityText}>Style preference (your choice — never guessed from photo):</Text>
          <View style={styles.filterRow}>
            {(['all', 'masculine', 'feminine', 'unisex'] as StylePref[]).map((pref) => (
              <Pressable
                key={pref}
                onPress={() => setStylePref(pref)}
                style={[styles.filterChip, stylePref === pref && styles.filterChipActive]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    stylePref === pref && styles.filterChipTextActive,
                  ]}
                >
                  {pref.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.qualityText}>Hair type / texture:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {(['any', 'straight', 'wavy', 'curly', 'coily'] as TexturePref[]).map((tex) => (
              <Pressable
                key={tex}
                onPress={() => setHairType(tex)}
                style={[styles.filterChip, hairType === tex && styles.filterChipActive]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    hairType === tex && styles.filterChipTextActive,
                  ]}
                >
                  {tex.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {recsQuery.isLoading && (
            <StateBanner type="info" message="Finding best matching hairstyles for your face shape..." />
          )}

          <StateBanner
            type="info"
            message="Virtual try-on is coming soon. Reference photos are shown below — no credits are deducted."
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.styleStrip}
          >
            {filteredRecs.map(({ hairstyle, score, reasons }) => {
              const isSelected = selectedStyleId === hairstyle.id;

              return (
                <Pressable
                  key={hairstyle.id}
                  onPress={() => handleTapStyle(hairstyle.id)}
                  style={[styles.styleCard, isSelected && styles.styleCardSelected]}
                >
                  <Image
                    source={{ uri: hairstyle.referenceImageUrl }}
                    style={styles.styleThumb}
                    contentFit="cover"
                  />
                  <View style={styles.styleBadgeRow}>
                    <PillBadge label={`${score}%`} tone="success" />
                    <PillBadge label="Try-On Soon" tone="neutral" />
                  </View>
                  <Text style={styles.styleName} numberOfLines={1}>
                    {hairstyle.name}
                  </Text>
                  <Text style={styles.styleMeta} numberOfLines={1}>
                    {hairstyle.length} • {hairstyle.maintenance} upkeep
                  </Text>
                  {reasons.slice(0, 2).map((reason, idx) => (
                    <Text key={idx} style={styles.styleReason} numberOfLines={2}>
                      • {reason}
                    </Text>
                  ))}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      {result && (
        <Card style={{ marginTop: spacing.lg, gap: 10, borderColor: colors.borderAccent }}>
          <View style={styles.rowBetween}>
            <Text style={styles.resultShape}>
              {result.faceShape.toUpperCase()} FACE
            </Text>
            <PillBadge
              label={`Quality: ${result.qualityStatus}`}
              tone={result.qualityStatus === 'poor' ? 'gold' : 'success'}
            />
          </View>
          <Text style={styles.qualityText}>
            Faces detected: {result.qualityReport.faceCount} • Blur score: {result.qualityReport.blurScore}
          </Text>
          <Text style={styles.bodyText}>{result.explanation}</Text>

          {result.proportions && (
            <View style={styles.metricsBox}>
              <Text style={styles.metricLine}>
                Length / Width Ratio: {result.proportions.lengthToWidthRatio}
              </Text>
              <Text style={styles.metricLine}>
                Forehead / Jaw Ratio: {result.proportions.foreheadToJawRatio}
              </Text>
              <Text style={styles.metricLine}>
                Cheekbone / Jaw Ratio: {result.proportions.cheekboneToJawRatio}
              </Text>
            </View>
          )}

          {result.qualityReport.issues.length > 0 && (
            <StateBanner type="warning" message={result.qualityReport.issues.join(' ')} />
          )}

          <StateBanner type="info" message={result.uncertaintyNote} />
        </Card>
      )}

      {user && (
        <View style={{ marginTop: spacing.lg, gap: 10 }}>
          <Text style={styles.sectionTitle}>
            Recent Scans ({historyQuery.data?.items.length ?? 0})
          </Text>
          {(historyQuery.data?.items ?? []).length === 0 ? (
            <StateBanner type="info" message="No scans yet. Capture or choose a portrait above to run your first analysis." />
          ) : (
            (historyQuery.data?.items ?? []).slice(0, 5).map((item) => (
              <Card key={item.id} style={{ gap: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={styles.historyShape}>{item.faceShape.toUpperCase()}</Text>
                  <PillBadge label={item.qualityStatus} tone="neutral" />
                </View>
                <Text style={styles.qualityText}>{item.explanation}</Text>
              </Card>
            ))
          )}
        </View>
      )}

      <Modal
        visible={fullModalOpen}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setFullModalOpen(false)}
      >
        <View style={styles.fullModal}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>
              {selectedStyleName ? `${selectedStyleName} Preview` : 'Portrait Preview'}
            </Text>
            <Pressable onPress={() => setFullModalOpen(false)}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          {displayedImageUri && (
            <Interactive360Viewer
              angleImages={viewerAngleImages}
              height={420}
              label={previewBadgeLabel}
              isGenerating={isGeneratingStyle}
              onCaptureAngle={handleCaptureAngle}
            />
          )}

          <View style={styles.actionRow}>
            {currentAppliedJob?.resultImageUrl && (
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  title={showOriginal ? 'Show Applied' : 'Compare Original'}
                  variant="secondary"
                  onPress={() => setShowOriginal((v) => !v)}
                />
              </View>
            )}
            {currentAppliedJob?.resultImageUrl && (
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  title="Save Look"
                  onPress={() => saveLookMutation.mutate()}
                  loading={saveLookMutation.isPending}
                />
              </View>
            )}
          </View>

          <PrimaryButton title="Open in Try-On Studio" variant="outline" onPress={openTryOnStudio} />
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 48 },
  title: { fontSize: 22, fontWeight: '800', color: colors.text, marginTop: 8 },
  subtitle: { fontSize: 13, color: colors.textMuted, marginTop: 4, lineHeight: 19 },
  btnRow: { flexDirection: 'row', gap: 10, marginVertical: spacing.md },
  actionRow: { flexDirection: 'row', gap: 10 },
  captionMuted: { fontSize: 11, color: colors.textMuted, textAlign: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  resultShape: { fontSize: 20, fontWeight: '800', color: colors.primaryLight },
  qualityText: { fontSize: 12, color: colors.textMuted },
  bodyText: { fontSize: 14, color: colors.text, lineHeight: 20 },
  metricsBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    padding: 12,
    gap: 4,
  },
  metricLine: { fontSize: 13, color: colors.text, fontWeight: '600' },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  historyShape: { fontSize: 14, fontWeight: '700', color: colors.text },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  filterChipTextActive: {
    color: '#fff',
  },
  styleStrip: {
    gap: 12,
    paddingVertical: 4,
  },
  styleCard: {
    width: 158,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 6,
  },
  styleCardSelected: {
    borderColor: colors.primary,
    borderWidth: 2,
    backgroundColor: colors.surfaceElevated,
  },
  styleThumb: {
    width: '100%',
    height: 120,
    borderRadius: radius.sm,
  },
  styleBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  styleName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  styleMeta: {
    fontSize: 11,
    color: colors.textMuted,
    textTransform: 'capitalize',
  },
  styleReason: {
    fontSize: 11,
    color: colors.primaryLight,
    lineHeight: 15,
  },
  fullModal: {
    flex: 1,
    backgroundColor: colors.bg,
    padding: spacing.md,
    paddingTop: 52,
    gap: 14,
  },
  closeText: {
    color: colors.primaryLight,
    fontSize: 15,
    fontWeight: '700',
  },
});
