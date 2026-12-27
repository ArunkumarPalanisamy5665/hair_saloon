import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  findNodeHandle,
  Modal,
  NativeSyntheticEvent,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import {
  FaceAnalysisResponse,
  RecommendationItem,
} from '@styleai/shared-types';
import { FaceConsentModal } from '../../src/components/FaceConsentModal';
import { FaceShapeGuide } from '../../src/components/FaceShapeGuide';
import { HairstyleThumb } from '../../src/components/HairstyleThumb';
import {
  LiveCameraMetricsEvent as MetricsEvent,
  LiveCameraPhotoEvent as PhotoCapturedEvent,
  NativeLiveFaceCameraView,
} from '../../src/components/LiveFaceCameraNative';
import {
  Card,
  PillBadge,
  PrimaryButton,
  StateBanner,
} from '../../src/components/ui';
import { usePortraitPicker } from '../../src/hooks/usePortraitPicker';
import { apiClient, uploadPortraitToApi } from '../../src/services/api';
import { showRewardedAdGate } from '../../src/services/rewarded-ad';
import { useAuthStore } from '../../src/state/auth-store';
import { useThemeColors } from '../../src/state/theme-store';
import { radius, spacing, ThemeColors } from '../../src/theme/tokens';

type LengthFilter = 'all' | 'short' | 'medium' | 'long';
type StylePref = 'all' | 'masculine' | 'feminine' | 'unisex';
type TexturePref = 'any' | 'straight' | 'wavy' | 'curly' | 'coily';

const STEADY_MS_REQUIRED = 1500;

export default function AnalyseScreen() {
  const c = useThemeColors();
  const colors = c;
  const styles = useMemo(() => createStyles(c), [c]);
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

  const cameraRef = useRef<React.ComponentRef<NonNullable<typeof NativeLiveFaceCameraView>>>(null);
  const steadyStartRef = useRef<number | null>(null);
  const captureFiredRef = useRef(false);

  const [scanActive, setScanActive] = useState(false);
  const [hasCameraPerm, setHasCameraPerm] = useState(false);
  const [metrics, setMetrics] = useState<MetricsEvent>({ fps: 0, faceDetected: false, roll: 0 });
  const [holdProgress, setHoldProgress] = useState(0);
  const [autoProcessing, setAutoProcessing] = useState(false);
  const [autoStatus, setAutoStatus] = useState<string | null>(null);
  const [autoError, setAutoError] = useState<string | null>(null);

  const [previewUri, setPreviewUri] = useState<string | null>(activeSourcePreviewUri);
  const [result, setResult] = useState<FaceAnalysisResponse | null>(null);
  const [lengthFilter, setLengthFilter] = useState<LengthFilter>('all');
  const [stylePref, setStylePref] = useState<StylePref>('all');
  const [hairType, setHairType] = useState<TexturePref>('any');
  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(null);
  const [fullModalOpen, setFullModalOpen] = useState(false);
  const [pendingPickSource, setPendingPickSource] = useState<'camera' | 'library' | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const historyQuery = useQuery({
    queryKey: ['face-analyses-history'],
    queryFn: () => apiClient.get<{ items: FaceAnalysisResponse[] }>('/face-analyses'),
    enabled: !!user,
  });

  // Show only the fresh scan result from this session on Analyse;
  // previous scans live cleanly in Profile -> Face Scan History.
  const displayedResult = result;
  const effectiveShape = useMemo(() => {
    if (displayedResult?.faceShape && displayedResult.faceShape !== 'undetermined') {
      return displayedResult.faceShape;
    }
    return null;
  }, [displayedResult]);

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
    enabled: !!user && !!effectiveShape,
  });

  const saveLookMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/saved-looks', {
        title: `${selectedStyleName ?? 'Hairstyle'} Match`,
        collectionName: 'Favourites',
        hairstyleId: selectedStyleId ?? undefined,
      }),
    onSuccess: () => {
      setSaveMessage('Saved to Your Creations in Profile!');
      void qc.invalidateQueries({ queryKey: ['saved-looks'] });
    },
  });

  // Clean up steady timer when camera closes
  useEffect(() => {
    if (!scanActive) {
      steadyStartRef.current = null;
      captureFiredRef.current = false;
      setHoldProgress(0);
    }
  }, [scanActive]);

  const handleStartLiveAutoScan = async () => {
    setAutoError(null);
    setSaveMessage(null);
    if (!user) {
      setAutoError('Please sign in first to scan and analyse your face.');
      return;
    }
    try {
      // Explicit consent granted by tapping "Start Face Scan (I Agree)"
      setAutoStatus('Recording consent (v1.2)...');
      await apiClient.post('/users/me/consents', {
        consentType: 'face_processing',
        granted: true,
        version: '1.2',
      });
      setAutoStatus(null);

      setAutoStatus('Loading sponsor video...');
      await showRewardedAdGate();
      setAutoStatus(null);

      if (Platform.OS === 'android') {
        const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          setAutoError('Camera permission is required for live face scanning.');
          return;
        }
        setHasCameraPerm(true);
        captureFiredRef.current = false;
        steadyStartRef.current = null;
        setScanActive(true);
      } else {
        setPendingPickSource('camera');
      }
    } catch (err: unknown) {
      setAutoStatus(null);
      setAutoError(err instanceof Error ? err.message : 'Unable to start face scan');
    }
  };

  const triggerNativeCapture = () => {
    if (captureFiredRef.current || Platform.OS !== 'android') return;
    captureFiredRef.current = true;
    const handle = findNodeHandle(cameraRef.current);
    if (handle != null) {
      UIManager.dispatchViewManagerCommand(handle, 'capture', []);
    }
  };

  const handleMetrics = (e: NativeSyntheticEvent<MetricsEvent>) => {
    const m = e.nativeEvent;
    setMetrics(m);
    if (!scanActive || autoProcessing || captureFiredRef.current) return;

    const straight = Math.abs(m.yaw ?? 0) < 0.25;
    const steady = m.faceDetected && Math.abs(m.roll) < 18 && straight;
    if (steady) {
      const now = Date.now();
      if (steadyStartRef.current === null) {
        steadyStartRef.current = now;
      }
      const elapsed = now - steadyStartRef.current;
      const pct = Math.min(1, elapsed / STEADY_MS_REQUIRED);
      setHoldProgress(pct);
      if (elapsed >= STEADY_MS_REQUIRED) {
        triggerNativeCapture();
      }
    } else {
      steadyStartRef.current = null;
      setHoldProgress(0);
    }
  };

  const handlePhotoCaptured = async (e: NativeSyntheticEvent<PhotoCapturedEvent>) => {
    const uri = e.nativeEvent.uri;
    setScanActive(false);
    setAutoProcessing(true);
    setAutoError(null);
    setPreviewUri(uri);
    try {
      setAutoStatus('Uploading captured portrait...');
      const uploaded = await uploadPortraitToApi('face_analysis', uri, 'image/jpeg');
      setActiveSourceAsset(uploaded.assetId, uri);

      setAutoStatus('Analysing your face shape...');
      const analysis = await apiClient.post<FaceAnalysisResponse>('/face-analyses', {
        assetId: uploaded.assetId,
      });
      setResult(analysis);
      if (analysis.faceShape && analysis.faceShape !== 'undetermined') {
        setActiveFaceShape(analysis.faceShape);
      }
      void qc.invalidateQueries({ queryKey: ['face-analyses-history'] });
      void qc.invalidateQueries({ queryKey: ['analyse-recs'] });
      setAutoStatus(null);
    } catch (err: unknown) {
      setAutoStatus(null);
      setAutoError(err instanceof Error ? err.message : 'Face analysis failed');
    } finally {
      setAutoProcessing(false);
    }
  };

  const handlePickLibrary = () => {
    setAutoError(null);
    setSaveMessage(null);
    setPendingPickSource('library');
  };

  const handleConsentAgreeAndPick = async () => {
    const source = pendingPickSource;
    setPendingPickSource(null);
    if (!source) return;
    setAutoStatus('Loading sponsor video...');
    await showRewardedAdGate();
    setAutoStatus(null);
    const out = await pickAndProcess(source, { runFaceAnalysis: true, consentConfirmed: true });
    if (out) {
      setPreviewUri(out.uri);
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

  const handleTapStyle = (styleId: string) => {
    setSelectedStyleId(styleId);
    setSelectedTryOnHairstyleId(styleId);
    setSaveMessage(null);
  };

  const filteredRecs = recsQuery.data?.items ?? [];
  const selectedStyleName = filteredRecs.find((r) => r.hairstyle.id === selectedStyleId)?.hairstyle.name;
  const displayedImageUri = previewUri ?? activeSourcePreviewUri;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: c.bg }]}
      contentContainerStyle={[styles.content, { paddingBottom: 112 }]}
    >
      <PillBadge label="Face Shape Scan" tone="primary" />
      <Text style={styles.title}>Face Scan & Your Match</Text>

      {/* FRONT CAMERA FIRST: Consent CTA -> Embedded Live Skeleton Preview -> Auto-Capture */}
      {scanActive && hasCameraPerm && NativeLiveFaceCameraView ? (
        <View style={styles.liveCameraBox}>
          <NativeLiveFaceCameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            showMesh
            overlayStyle="none"
            onMetrics={handleMetrics}
            onPhotoCaptured={handlePhotoCaptured}
            onCameraError={(e) => {
              setAutoError(e.nativeEvent.message);
              setScanActive(false);
            }}
          />
          <View style={styles.liveTopHud}>
            <View style={styles.hudPill}>
              <Text style={styles.hudText}>
                {metrics.fps.toFixed(1)} FPS • {metrics.faceDetected ? 'Face tracked' : 'Centre face'}
              </Text>
            </View>
            <Pressable style={styles.hudClose} onPress={() => setScanActive(false)}>
              <Ionicons name="close" size={18} color="#fff" />
            </Pressable>
          </View>
          <View style={styles.liveBottomHud}>
            <Text style={styles.holdText}>
              {metrics.faceDetected
                ? Math.abs(metrics.yaw ?? 0) >= 0.25
                  ? 'Face straight ahead'
                  : Math.abs(metrics.roll) >= 18
                    ? 'Keep head level'
                    : `Hold steady… auto-capturing (${Math.round(holdProgress * 100)}%)`
                : 'Position your face inside the frame'}
            </Text>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(holdProgress * 100)}%` }]} />
            </View>
            <Pressable style={styles.manualBtn} onPress={triggerNativeCapture}>
              <Text style={styles.manualBtnText}>Capture Now</Text>
            </Pressable>
          </View>
        </View>
      ) : displayedImageUri ? (
        <View style={{ gap: 10, marginTop: spacing.sm }}>
          <Pressable onPress={() => setFullModalOpen(true)} style={styles.cleanPreviewBox}>
            <Image source={{ uri: displayedImageUri }} style={styles.cleanPreviewImg} contentFit="cover" />
            <View style={styles.previewBadge}>
              <Text style={styles.previewBadgeText}>
                {effectiveShape ? `${effectiveShape.toUpperCase()} FACE` : 'Scanned Portrait'}
              </Text>
            </View>
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                setPreviewUri(null);
                setResult(null);
                setAutoError(null);
                setAutoStatus(null);
                setSaveMessage(null);
                setSelectedStyleId(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Remove scanned photo"
              style={styles.removePreviewBtn}
            >
              <Ionicons name="close" size={18} color="#fff" />
            </Pressable>
          </Pressable>
          <View style={styles.btnRow}>
            <View style={{ flex: 1 }}>
              <PrimaryButton title="Rescan Face (I Agree)" onPress={handleStartLiveAutoScan} />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton title="Choose Photo" variant="secondary" onPress={handlePickLibrary} loading={loading} />
            </View>
          </View>
        </View>
      ) : (
        <Card style={styles.scanGateCard}>
          <Ionicons name="scan-outline" size={40} color={colors.primaryLight} />
          <Text style={styles.scanGateTitle}>Live Front-Camera Face Scan</Text>
          <Text style={styles.scanGateDesc}>
            Opens your front camera with a live 478-point face skeleton, auto-captures when steady for 1.5s, and displays your match report below. By tapping below you agree to private face-processing consent (v1.2).
          </Text>
          <PrimaryButton
            title="Start Face Scan (I Agree)"
            onPress={handleStartLiveAutoScan}
            loading={autoProcessing}
          />
          <View style={styles.btnRow}>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                title="Choose Photo"
                variant="secondary"
                onPress={handlePickLibrary}
                loading={loading}
              />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                title="AR Filter Mode"
                variant="outline"
                onPress={() => router.push('/live-camera')}
              />
            </View>
          </View>
        </Card>
      )}

      {(autoStatus || step) && <View style={{ marginTop: 10 }}><StateBanner type="info" message={autoStatus ?? step ?? ''} /></View>}
      {(autoError || error) && <View style={{ marginTop: 10 }}><StateBanner type="error" message={autoError ?? error ?? ''} /></View>}
      {saveMessage && <View style={{ marginTop: 10 }}><StateBanner type="success" message={saveMessage} /></View>}

      {/* YOUR MATCH REPORT (immediately below camera / preview) */}
      {effectiveShape && (
        <View style={{ marginTop: spacing.lg, gap: 12 }}>
          <View style={styles.filterRow}>
            {(['all', 'short', 'medium', 'long'] as LengthFilter[]).map((len) => (
              <Pressable
                key={len}
                onPress={() => setLengthFilter(len)}
                style={[styles.filterChip, len !== 'all' && lengthFilter === len && styles.filterChipActive]}
              >
                <Text style={[styles.filterChipText, len !== 'all' && lengthFilter === len && styles.filterChipTextActive]}>
                  {len === 'all' ? 'All Lengths' : len.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {(['all', 'masculine', 'feminine', 'unisex'] as StylePref[]).map((pref) => (
              <Pressable
                key={pref}
                onPress={() => setStylePref(pref)}
                style={[styles.filterChip, pref !== 'all' && stylePref === pref && styles.filterChipActive]}
              >
                <Text style={[styles.filterChipText, pref !== 'all' && stylePref === pref && styles.filterChipTextActive]}>
                  {pref === 'all' ? 'All Styles' : pref.toUpperCase()}
                </Text>
              </Pressable>
            ))}
            {(['any', 'straight', 'wavy', 'curly', 'coily'] as TexturePref[]).map((tex) => (
              <Pressable
                key={tex}
                onPress={() => setHairType(tex)}
                style={[styles.filterChip, tex !== 'any' && hairType === tex && styles.filterChipActive]}
              >
                <Text style={[styles.filterChipText, tex !== 'any' && hairType === tex && styles.filterChipTextActive]}>
                  {tex === 'any' ? 'Any Hair' : tex.toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {filteredRecs.length > 0 && (
            <Card style={styles.matchHeroCard}>
              <Text style={styles.matchKicker}>YOUR MATCH • {effectiveShape.toUpperCase()} FACE</Text>
              <View style={styles.matchRing}>
                <Text style={styles.matchScoreText}>{filteredRecs[0].score}%</Text>
                <Text style={styles.matchRingSub}>MATCH</Text>
              </View>
              <Text style={styles.matchHeroTitle}>{filteredRecs[0].hairstyle.name}</Text>
              <Text style={styles.matchHeroDesc}>{filteredRecs[0].hairstyle.description}</Text>

              <View style={styles.whyBox}>
                <Text style={styles.whyHeading}>WHY IT FITS</Text>
                {filteredRecs[0].reasons.map((r, i) => (
                  <Text key={i} style={styles.whyItem}>✓ {r}</Text>
                ))}
              </View>

              {filteredRecs.length > 1 && (
                <View style={styles.otherList}>
                  <Text style={styles.whyHeading}>OTHER STYLES FOR YOU</Text>
                  {filteredRecs.slice(1, 4).map((item) => (
                    <Pressable
                      key={item.hairstyle.id}
                      style={styles.otherRow}
                      onPress={() => handleTapStyle(item.hairstyle.id)}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={styles.otherName}>{item.hairstyle.name}</Text>
                        <Text style={styles.otherPct}>{item.score}% match</Text>
                      </View>
                      <View style={styles.barTrack}>
                        <View style={[styles.barFill, { width: `${item.score}%` }]} />
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}

              {filteredRecs.some((r) => r.score < 60) && (
                <View style={styles.avoidBox}>
                  <Text style={styles.avoidHeading}>CONSIDER CAREFULLY</Text>
                  {filteredRecs
                    .filter((r) => r.score < 60)
                    .slice(0, 2)
                    .map((r) => (
                      <Text key={r.hairstyle.id} style={styles.avoidItem}>
                        • {r.hairstyle.name} ({r.score}%) — less aligned with your current filters
                      </Text>
                    ))}
                </View>
              )}
            </Card>
          )}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.styleStrip}>
            {filteredRecs.map(({ hairstyle, score, reasons }) => {
              const isSelected = selectedStyleId === hairstyle.id;
              return (
                <Pressable
                  key={hairstyle.id}
                  onPress={() => handleTapStyle(hairstyle.id)}
                  style={[styles.styleCard, isSelected && styles.styleCardSelected]}
                >
                  <HairstyleThumb uri={hairstyle.referenceImageUrl} style={styles.styleThumb} />
                  <View style={styles.styleBadgeRow}>
                    <PillBadge label={`${score}%`} tone="success" />
                    <PillBadge label="Try-On Soon" tone="neutral" />
                  </View>
                  <Text style={styles.styleName} numberOfLines={1}>{hairstyle.name}</Text>
                  {reasons[0] && (
                    <Text style={styles.styleReason} numberOfLines={2}>• {reasons[0]}</Text>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>

          {selectedStyleId && (
            <PrimaryButton
              title={`Save ${selectedStyleName ?? 'Style'} to Creations`}
              onPress={() => saveLookMutation.mutate()}
              loading={saveLookMutation.isPending}
            />
          )}
        </View>
      )}

      {displayedResult && (
        <Card style={{ marginTop: spacing.lg, gap: 8 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.resultShape}>{displayedResult.faceShape.toUpperCase()} FACE</Text>
            <PillBadge
              label={`Quality: ${displayedResult.qualityStatus}`}
              tone={displayedResult.qualityStatus === 'poor' ? 'gold' : 'success'}
            />
          </View>
          <Text style={styles.bodyText}>{displayedResult.explanation}</Text>
          {displayedResult.proportions && (
            <View style={styles.metricsBox}>
              <Text style={styles.metricLine}>Length / Width: {displayedResult.proportions.lengthToWidthRatio}</Text>
              <Text style={styles.metricLine}>Forehead / Jaw: {displayedResult.proportions.foreheadToJawRatio}</Text>
              <Text style={styles.metricLine}>Cheekbone / Jaw: {displayedResult.proportions.cheekboneToJawRatio}</Text>
            </View>
          )}
          <StateBanner type="info" message={displayedResult.uncertaintyNote} />
        </Card>
      )}

      <View style={{ marginTop: spacing.lg }}>
        <FaceShapeGuide detectedShape={effectiveShape} />
      </View>

      <Modal visible={fullModalOpen} animationType="slide" onRequestClose={() => setFullModalOpen(false)}>
        <View style={styles.fullModal}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>Portrait Preview</Text>
            <Pressable onPress={() => setFullModalOpen(false)}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
          {displayedImageUri && (
            <View style={styles.cleanPreviewBoxLarge}>
              <Image source={{ uri: displayedImageUri }} style={styles.cleanPreviewImg} contentFit="cover" />
            </View>
          )}
        </View>
      </Modal>

      <FaceConsentModal
        visible={pendingPickSource !== null}
        onCancel={() => setPendingPickSource(null)}
        onAgree={handleConsentAgreeAndPick}
      />
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 112 },
  title: { fontSize: 22, fontWeight: '800', color: colors.text, marginTop: 8 },
  btnRow: { flexDirection: 'row', gap: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  scanGateCard: {
    marginTop: spacing.sm,
    alignItems: 'center',
    gap: 12,
    paddingVertical: 20,
    borderColor: colors.borderAccent,
  },
  scanGateTitle: { fontSize: 18, fontWeight: '800', color: colors.text, textAlign: 'center' },
  scanGateDesc: { fontSize: 12, color: colors.textMuted, textAlign: 'center', lineHeight: 18 },
  liveCameraBox: {
    marginTop: spacing.sm,
    width: '100%',
    height: 410,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: colors.borderAccent,
    position: 'relative',
  },
  liveTopHud: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  hudPill: {
    backgroundColor: 'rgba(10,8,18,0.8)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderAccent,
  },
  hudText: { color: colors.primaryLight, fontSize: 11, fontWeight: '700' },
  hudClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(10,8,18,0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  liveBottomHud: {
    position: 'absolute',
    bottom: 12,
    left: 14,
    right: 14,
    alignItems: 'center',
    gap: 8,
  },
  holdText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: 'rgba(10,8,18,0.75)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.2)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: colors.primaryLight },
  manualBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
  },
  manualBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  cleanPreviewBox: {
    width: '100%',
    height: 300,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#0A0812',
    borderWidth: 1,
    borderColor: colors.borderAccent,
    position: 'relative',
  },
  cleanPreviewBoxLarge: {
    width: '100%',
    height: 440,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#0A0812',
  },
  cleanPreviewImg: { width: '100%', height: '100%' },
  previewBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(13,10,22,0.82)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.borderAccent,
  },
  previewBadgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  removePreviewBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(13,10,22,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultShape: { fontSize: 18, fontWeight: '800', color: colors.primaryLight },
  bodyText: { fontSize: 13, color: colors.text, lineHeight: 19 },
  metricsBox: { backgroundColor: colors.surfaceElevated, borderRadius: radius.md, padding: 10, gap: 3 },
  metricLine: { fontSize: 12, color: colors.text, fontWeight: '600' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterChipText: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  filterChipTextActive: { color: '#fff' },
  styleStrip: { gap: 12, paddingVertical: 4 },
  styleCard: {
    width: 158,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 6,
  },
  styleCardSelected: { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.surfaceElevated },
  styleThumb: { width: '100%', height: 120, borderRadius: radius.sm },
  styleBadgeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4 },
  styleName: { fontSize: 13, fontWeight: '700', color: colors.text },
  styleReason: { fontSize: 11, color: colors.primaryLight, lineHeight: 15 },
  matchHeroCard: {
    backgroundColor: colors.surface,
    borderColor: colors.borderAccent,
    alignItems: 'center',
    gap: 10,
    paddingVertical: 18,
  },
  matchKicker: { fontSize: 11, fontWeight: '800', letterSpacing: 1.4, color: colors.textMuted },
  matchRing: {
    width: 108,
    height: 108,
    borderRadius: 54,
    borderWidth: 6,
    borderColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.primaryMuted,
  },
  matchScoreText: { fontSize: 28, fontWeight: '900', color: colors.text },
  matchRingSub: { fontSize: 10, fontWeight: '700', color: colors.primaryLight, letterSpacing: 1 },
  matchHeroTitle: { fontSize: 20, fontWeight: '800', color: colors.text, textAlign: 'center' },
  matchHeroDesc: { fontSize: 13, color: colors.textMuted, textAlign: 'center', lineHeight: 19 },
  whyBox: { width: '100%', backgroundColor: colors.surfaceElevated, borderRadius: radius.md, padding: 12, gap: 6 },
  whyHeading: { fontSize: 11, fontWeight: '800', color: colors.textMuted, letterSpacing: 0.8 },
  whyItem: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
  otherList: { width: '100%', gap: 8 },
  otherRow: { backgroundColor: colors.surfaceElevated, borderRadius: radius.md, padding: 10, gap: 6 },
  otherName: { fontSize: 13, fontWeight: '700', color: colors.text },
  otherPct: { fontSize: 12, fontWeight: '700', color: colors.primaryLight },
  barTrack: { width: '100%', height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: colors.primary, borderRadius: 3 },
  avoidBox: {
    width: '100%',
    backgroundColor: colors.dangerMuted,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    padding: 12,
    gap: 4,
  },
  avoidHeading: { fontSize: 11, fontWeight: '800', color: colors.danger, letterSpacing: 0.8 },
  avoidItem: { fontSize: 12, color: colors.text, lineHeight: 17 },
  fullModal: { flex: 1, backgroundColor: colors.bg, padding: spacing.md, paddingTop: 52, gap: 14 },
  closeText: { color: colors.primaryLight, fontSize: 15, fontWeight: '700' },
  });
