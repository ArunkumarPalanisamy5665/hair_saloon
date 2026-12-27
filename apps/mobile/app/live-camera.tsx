import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  findNodeHandle,
  PanResponder,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { FaceAnalysisResponse } from '@styleai/shared-types';
import { FaceConsentModal } from '../src/components/FaceConsentModal';
import {
  LiveCameraMetricsEvent as MetricsEvent,
  NativeLiveFaceCameraView,
} from '../src/components/LiveFaceCameraNative';
import { apiClient, uploadPortraitToApi } from '../src/services/api';
import { useAuthStore } from '../src/state/auth-store';
import { colors, radius, spacing } from '../src/theme/tokens';

export type LiveOverlayStyle = 'none' | 'quiff' | 'bob' | 'waves';

const OVERLAY_OPTIONS: Array<{ key: LiveOverlayStyle; label: string }> = [
  { key: 'none', label: 'Mesh Only' },
  { key: 'quiff', label: 'Quiff' },
  { key: 'bob', label: 'Bob' },
  { key: 'waves', label: 'Waves' },
];

export default function LiveCameraScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, setActiveSourceAsset, setActiveFaceShape } = useAuthStore();
  const cameraRef = useRef<React.ComponentRef<NonNullable<typeof NativeLiveFaceCameraView>>>(null);

  const [hasPermission, setHasPermission] = useState(Platform.OS !== 'android');
  const [showMesh, setShowMesh] = useState(true);
  const [overlayIndex, setOverlayIndex] = useState(0);
  const [metrics, setMetrics] = useState<MetricsEvent>({ fps: 0, faceDetected: false, roll: 0 });
  const [capturedUri, setCapturedUri] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    (async () => {
      const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
      setHasPermission(granted === PermissionsAndroid.RESULTS.GRANTED);
      if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
        setErrorMsg('Camera permission is required for the live AR preview.');
      }
    })();
  }, []);

  const swipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, g) => Math.abs(g.dx) > 35 && Math.abs(g.dy) < 40,
        onPanResponderRelease: (_evt, g) => {
          if (g.dx < -45) {
            setOverlayIndex((idx) => (idx + 1) % OVERLAY_OPTIONS.length);
          } else if (g.dx > 45) {
            setOverlayIndex((idx) => (idx - 1 + OVERLAY_OPTIONS.length) % OVERLAY_OPTIONS.length);
          }
        },
      }),
    []
  );

  const handleCapture = () => {
    if (Platform.OS !== 'android') return;
    const handle = findNodeHandle(cameraRef.current);
    if (handle != null) {
      UIManager.dispatchViewManagerCommand(handle, 'capture', []);
    }
  };

  const handleUseAndAnalyze = () => {
    if (!user) {
      setErrorMsg('Please sign in first to upload and analyse your face.');
      return;
    }
    setErrorMsg(null);
    setConsentOpen(true);
  };

  const handleConsentAgreeAndAnalyze = async () => {
    setConsentOpen(false);
    if (!capturedUri) return;
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      setStatusMsg('Recording consent (v1.2)...');
      await apiClient.post('/users/me/consents', {
        consentType: 'face_processing',
        granted: true,
        version: '1.2',
      });
      setStatusMsg('Uploading captured photo...');
      const uploaded = await uploadPortraitToApi('face_analysis', capturedUri, 'image/jpeg');
      setActiveSourceAsset(uploaded.assetId, capturedUri);

      setStatusMsg('Analysing face proportions...');
      const analysis = await apiClient.post<FaceAnalysisResponse>('/face-analyses', {
        assetId: uploaded.assetId,
      });
      if (analysis.faceShape && analysis.faceShape !== 'undetermined') {
        setActiveFaceShape(analysis.faceShape);
      }
      void qc.invalidateQueries({ queryKey: ['face-analyses-history'] });
      void qc.invalidateQueries({ queryKey: ['analyse-recs'] });
      setStatusMsg(null);
      router.replace('/(tabs)/analyse');
    } catch (err: unknown) {
      setStatusMsg(null);
      setErrorMsg(err instanceof Error ? err.message : 'Face analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  const activeOption = OVERLAY_OPTIONS[overlayIndex];

  if (Platform.OS !== 'android' || !NativeLiveFaceCameraView) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Live Camera AR Prototype</Text>
        <Text style={styles.muted}>Currently built for Android dev builds only.</Text>
        <Pressable style={styles.closeBtn} onPress={() => router.back()}>
          <Text style={styles.btnText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {hasPermission && !capturedUri ? (
        <View style={styles.cameraContainer} {...swipeResponder.panHandlers}>
          <NativeLiveFaceCameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            showMesh={showMesh}
            overlayStyle={activeOption.key}
            onMetrics={(e) => setMetrics(e.nativeEvent)}
            onPhotoCaptured={(e) => setCapturedUri(e.nativeEvent.uri)}
            onCameraError={(e) => setErrorMsg(e.nativeEvent.message)}
          />
        </View>
      ) : capturedUri ? (
        <View style={styles.cameraContainer}>
          <Image source={{ uri: capturedUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
        </View>
      ) : (
        <View style={styles.center}>
          <Text style={styles.muted}>{errorMsg ?? 'Requesting camera permission...'}</Text>
        </View>
      )}

      {/* Top HUD */}
      <View style={styles.topBar}>
        <View style={styles.metricsPill}>
          <Text style={styles.metricsText}>
            {metrics.fps.toFixed(1)} FPS • {metrics.faceDetected ? 'Face tracked' : 'No face'}
          </Text>
        </View>
        <View style={styles.topRight}>
          <Pressable
            style={[styles.pillBtn, showMesh && styles.pillBtnActive]}
            onPress={() => setShowMesh((v) => !v)}
          >
            <Text style={styles.pillText}>{showMesh ? 'Mesh ON' : 'Mesh OFF'}</Text>
          </Pressable>
          <Pressable style={styles.pillBtn} onPress={() => router.back()}>
            <Text style={styles.pillText}>✕</Text>
          </Pressable>
        </View>
      </View>

      {/* Honest Disclaimer */}
      <View style={styles.disclaimerWrap}>
        <Text style={styles.disclaimerText}>
          AR Prototype • Approximate 2D vector overlay (does not hide existing hair)
        </Text>
      </View>

      {errorMsg && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      )}

      {statusMsg && (
        <View style={styles.statusBanner}>
          <Text style={styles.errorText}>{statusMsg}</Text>
        </View>
      )}

      {/* Bottom Controls */}
      <View style={styles.bottomPanel}>
        {capturedUri ? (
          <View style={styles.captureActions}>
            <Pressable
              style={styles.actionBtn}
              onPress={() => {
                setCapturedUri(null);
                setErrorMsg(null);
              }}
              disabled={analyzing}
            >
              <Text style={styles.btnText}>Retake</Text>
            </Pressable>
            <Pressable
              style={[styles.actionBtn, styles.actionPrimary, analyzing && { opacity: 0.6 }]}
              onPress={handleUseAndAnalyze}
              disabled={analyzing}
            >
              <Text style={styles.btnText}>
                {analyzing ? 'Analysing...' : 'Use & Analyse Face'}
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.chipRow}>
              {OVERLAY_OPTIONS.map((opt, idx) => (
                <Pressable
                  key={opt.key}
                  onPress={() => setOverlayIndex(idx)}
                  style={[styles.chip, idx === overlayIndex && styles.chipActive]}
                >
                  <Text style={[styles.chipText, idx === overlayIndex && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.swipeHint}>Swipe left/right on camera to switch overlay</Text>
            <Pressable style={styles.shutterOuter} onPress={handleCapture}>
              <View style={styles.shutterInner} />
            </Pressable>
          </>
        )}
      </View>

      <FaceConsentModal
        visible={consentOpen}
        onCancel={() => setConsentOpen(false)}
        onAgree={handleConsentAgreeAndAnalyze}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  cameraContainer: { flex: 1 },
  center: {
    flex: 1,
    backgroundColor: colors.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
    gap: 12,
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  muted: { fontSize: 13, color: colors.textMuted, textAlign: 'center' },
  topBar: {
    position: 'absolute',
    top: 44,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topRight: { flexDirection: 'row', gap: 8 },
  metricsPill: {
    backgroundColor: 'rgba(10, 8, 18, 0.78)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: colors.borderAccent,
  },
  metricsText: { color: colors.primaryLight, fontSize: 12, fontWeight: '700' },
  pillBtn: {
    backgroundColor: 'rgba(10, 8, 18, 0.78)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  disclaimerWrap: {
    position: 'absolute',
    top: 90,
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  disclaimerText: {
    backgroundColor: 'rgba(10, 8, 18, 0.72)',
    color: '#E5E7EB',
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  errorBanner: {
    position: 'absolute',
    top: 124,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(127, 29, 29, 0.9)',
    padding: 10,
    borderRadius: radius.md,
  },
  errorText: { color: '#fff', fontSize: 12, textAlign: 'center' },
  statusBanner: {
    position: 'absolute',
    top: 124,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(67, 56, 202, 0.92)',
    padding: 10,
    borderRadius: radius.md,
  },
  bottomPanel: {
    position: 'absolute',
    bottom: 28,
    left: 16,
    right: 16,
    alignItems: 'center',
    gap: 10,
  },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 13, 24, 0.80)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: '#fff' },
  swipeHint: { color: 'rgba(255,255,255,0.75)', fontSize: 11 },
  shutterOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 4,
    borderColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
  shutterInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#fff',
  },
  captureActions: { flexDirection: 'row', gap: 12, width: '100%' },
  actionBtn: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  closeBtn: {
    marginTop: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  btnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
