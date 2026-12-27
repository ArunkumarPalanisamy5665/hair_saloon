import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { colors, radius } from '../theme/tokens';

export const TURNAROUND_ANGLES = [
  { deg: 0, shortLabel: 'Front', name: 'Front' },
  { deg: 315, shortLabel: 'Front-L', name: 'Front-Left' },
  { deg: 270, shortLabel: 'Left', name: 'Left' },
  { deg: 45, shortLabel: 'Front-R', name: 'Front-Right' },
  { deg: 90, shortLabel: 'Right', name: 'Right' },
  { deg: 180, shortLabel: 'Back', name: 'Back' },
] as const;

export type TurnaroundAngleDeg = (typeof TURNAROUND_ANGLES)[number]['deg'];

export type AngleImageSource = 'captured' | 'ai_generated';

interface Interactive360ViewerProps {
  /** Map of angle degrees to real image URIs (never duplicated/mirrored to fake angles) */
  angleImages: Partial<Record<TurnaroundAngleDeg, string>>;
  /** Optional map labeling whether each angle is a captured photo or an AI-generated approximate view */
  angleSources?: Partial<Record<TurnaroundAngleDeg, AngleImageSource>>;
  height?: number;
  label?: string;
  isGenerating?: boolean;
  generatingLabel?: string;
  onExpandPress?: () => void;
  /** Called when the user taps a missing angle pill to capture a real photo for that angle */
  onCaptureAngle?: (deg: TurnaroundAngleDeg) => void;
  /** Lets the parent ScrollView disable vertical scrolling during horizontal angle drags */
  onGestureActiveChange?: (active: boolean) => void;
}

export function Interactive360Viewer({
  angleImages,
  angleSources,
  height = 330,
  label,
  isGenerating = false,
  generatingLabel = 'Applying hairstyle...',
  onExpandPress,
  onCaptureAngle,
  onGestureActiveChange,
}: Interactive360ViewerProps) {
  const availableAngles = useMemo(
    () => TURNAROUND_ANGLES.filter((a) => !!angleImages[a.deg]),
    [angleImages]
  );

  const [currentDeg, setCurrentDeg] = useState<TurnaroundAngleDeg>(0);

  const dragAccumRef = useRef(0);
  const availableRef = useRef(availableAngles);
  availableRef.current = availableAngles;
  const currentDegRef = useRef(currentDeg);
  currentDegRef.current = currentDeg;
  const gestureCbRef = useRef(onGestureActiveChange);
  gestureCbRef.current = onGestureActiveChange;

  useEffect(() => {
    if (!angleImages[currentDeg] && availableAngles.length > 0) {
      setCurrentDeg(availableAngles[0].deg);
    }
  }, [angleImages, availableAngles, currentDeg]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) => {
          if (availableRef.current.length <= 1) return false;
          // Claim only clear horizontal drags so vertical ScrollView scrolling never conflicts
          return Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4 && Math.abs(gesture.dx) > 10;
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          dragAccumRef.current = 0;
          gestureCbRef.current?.(true);
        },
        onPanResponderMove: (_evt, gesture) => {
          const list = availableRef.current;
          if (list.length <= 1) return;
          const delta = gesture.dx - dragAccumRef.current;
          const stepPx = 48;
          if (Math.abs(delta) >= stepPx) {
            const steps = Math.trunc(delta / stepPx);
            dragAccumRef.current += steps * stepPx;
            const idx = list.findIndex((a) => a.deg === currentDegRef.current);
            const nextIdx = (idx + steps + list.length * 10) % list.length;
            setCurrentDeg(list[nextIdx].deg);
          }
        },
        onPanResponderRelease: () => {
          gestureCbRef.current?.(false);
        },
        onPanResponderTerminate: () => {
          gestureCbRef.current?.(false);
        },
      }),
    []
  );

  const activeMeta =
    TURNAROUND_ANGLES.find((a) => a.deg === currentDeg) ?? TURNAROUND_ANGLES[0];
  const activeUri =
    angleImages[currentDeg] ??
    (availableAngles.length > 0 ? angleImages[availableAngles[0].deg] : undefined);
  const activeSource: AngleImageSource = angleSources?.[currentDeg] ?? 'captured';

  const statusText =
    availableAngles.length <= 1
      ? `${activeMeta.name} view • Capture side photos for multi-angle view`
      : `${activeMeta.name} (${availableAngles.length}/${TURNAROUND_ANGLES.length} views) • Drag left/right`;

  const sourceLabel =
    activeSource === 'ai_generated' ? 'AI-generated approximate view' : 'Captured photo';

  return (
    <View style={styles.container}>
      <View style={[styles.viewerBox, { height }]}>
        <View style={styles.stage} {...panResponder.panHandlers}>
          {activeUri ? (
            <Image
              source={{ uri: activeUri }}
              style={styles.image}
              contentFit="cover"
              transition={140}
            />
          ) : (
            <View style={styles.emptyStage}>
              <Text style={styles.emptyText}>No portrait captured yet</Text>
            </View>
          )}
        </View>

        {label && (
          <View style={styles.topLeftBadge}>
            <Text style={styles.badgeText}>{label}</Text>
          </View>
        )}

        <View style={styles.topRightRow}>
          <View style={styles.sourcePill}>
            <Text style={styles.badgeText}>{sourceLabel}</Text>
          </View>
          {onExpandPress && (
            <Pressable style={styles.iconPill} onPress={onExpandPress}>
              <Text style={styles.badgeText}>⤢</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.bottomOverlay}>
          <View style={styles.angleBadge}>
            <Text style={styles.angleBadgeText}>{statusText}</Text>
          </View>
        </View>

        {isGenerating && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color={colors.primaryLight} />
            <Text style={styles.loadingText}>{generatingLabel}</Text>
          </View>
        )}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.angleStrip}
      >
        {TURNAROUND_ANGLES.map((angle) => {
          const hasImage = !!angleImages[angle.deg];
          const isActive = currentDeg === angle.deg && hasImage;
          return (
            <Pressable
              key={angle.deg}
              onPress={() => {
                if (hasImage) {
                  setCurrentDeg(angle.deg);
                } else {
                  onCaptureAngle?.(angle.deg);
                }
              }}
              style={[
                styles.angleChip,
                hasImage && styles.angleChipAvailable,
                isActive && styles.angleChipActive,
              ]}
            >
              <Text
                style={[
                  styles.angleChipText,
                  isActive && styles.angleChipTextActive,
                ]}
              >
                {hasImage ? angle.shortLabel : `+ ${angle.shortLabel}`}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: 8,
  },
  viewerBox: {
    width: '100%',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#0A0812',
    borderWidth: 1,
    borderColor: colors.borderAccent,
    position: 'relative',
  },
  stage: { width: '100%', height: '100%' },
  emptyStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  image: { width: '100%', height: '100%' },
  topLeftBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(13, 10, 22, 0.80)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.borderAccent,
  },
  topRightRow: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  sourcePill: {
    backgroundColor: 'rgba(13, 10, 22, 0.80)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.border,
  },
  iconPill: {
    backgroundColor: 'rgba(13, 10, 22, 0.80)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.border,
  },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  bottomOverlay: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    alignItems: 'center',
  },
  angleBadge: {
    backgroundColor: 'rgba(13, 10, 22, 0.82)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.border,
  },
  angleBadgeText: { color: colors.primaryLight, fontSize: 11, fontWeight: '700' },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11, 8, 18, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  angleStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  angleChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
  },
  angleChipAvailable: {
    borderStyle: 'solid',
    borderColor: colors.borderAccent,
  },
  angleChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    borderStyle: 'solid',
  },
  angleChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  angleChipTextActive: {
    color: '#fff',
  },
});
