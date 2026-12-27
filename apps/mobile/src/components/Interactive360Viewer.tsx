import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { colors, radius } from '../theme/tokens';

export const TURNAROUND_ANGLES = [
  { deg: 0, shortLabel: '0°', name: 'Front' },
  { deg: 45, shortLabel: '45°', name: 'Front-R' },
  { deg: 90, shortLabel: '90°', name: 'Right' },
  { deg: 135, shortLabel: '135°', name: 'Back-R' },
  { deg: 180, shortLabel: '180°', name: 'Back' },
  { deg: 225, shortLabel: '225°', name: 'Back-L' },
  { deg: 270, shortLabel: '270°', name: 'Left' },
  { deg: 315, shortLabel: '315°', name: 'Front-L' },
] as const;

export type TurnaroundAngleDeg = (typeof TURNAROUND_ANGLES)[number]['deg'];

interface Interactive360ViewerProps {
  /** Map of angle degrees to URI (works with just a single 0° photo; no extra uploads required) */
  angleImages: Partial<Record<TurnaroundAngleDeg, string>>;
  height?: number;
  label?: string;
  isGenerating?: boolean;
  generatingLabel?: string;
  onExpandPress?: () => void;
  /** Optional legacy callback — unused in single-photo mode */
  onCaptureAngle?: (deg: TurnaroundAngleDeg) => void;
}

const MAX_YAW = 34;
const MAX_PITCH = 10;

export function Interactive360Viewer({
  angleImages,
  height = 330,
  label,
  isGenerating = false,
  generatingLabel = 'Applying hairstyle...',
  onExpandPress,
}: Interactive360ViewerProps) {
  const availableAngles = useMemo(
    () => TURNAROUND_ANGLES.filter((a) => !!angleImages[a.deg]),
    [angleImages]
  );

  const [currentDeg, setCurrentDeg] = useState<TurnaroundAngleDeg>(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [yawDisplay, setYawDisplay] = useState(0);

  const yawAnim = useRef(new Animated.Value(0)).current;
  const pitchAnim = useRef(new Animated.Value(0)).current;
  const startYawRef = useRef(0);
  const startPitchRef = useRef(0);
  const dragAccumRef = useRef(0);
  const availableRef = useRef(availableAngles);
  availableRef.current = availableAngles;
  const currentDegRef = useRef(currentDeg);
  currentDegRef.current = currentDeg;

  useEffect(() => {
    if (!angleImages[currentDeg] && availableAngles.length > 0) {
      setCurrentDeg(availableAngles[0].deg);
    }
  }, [angleImages, availableAngles, currentDeg]);

  // Smooth auto-rotate sweep from a single photo (or step across angles if backend returns multiple)
  useEffect(() => {
    if (!autoRotate) return;

    if (availableAngles.length > 1) {
      const timer = setInterval(() => {
        const list = availableRef.current;
        const idx = list.findIndex((a) => a.deg === currentDegRef.current);
        setCurrentDeg(list[(idx + 1) % list.length].deg);
      }, 650);
      return () => clearInterval(timer);
    }

    let cancelled = false;
    const loop = () => {
      if (cancelled) return;
      Animated.sequence([
        Animated.timing(yawAnim, { toValue: MAX_YAW, duration: 1100, useNativeDriver: true }),
        Animated.timing(yawAnim, { toValue: -MAX_YAW, duration: 2200, useNativeDriver: true }),
        Animated.timing(yawAnim, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (finished && !cancelled) loop();
      });
    };
    loop();
    return () => {
      cancelled = true;
      yawAnim.stopAnimation();
    };
  }, [autoRotate, availableAngles.length, yawAnim]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6,
        onPanResponderGrant: () => {
          setAutoRotate(false);
          dragAccumRef.current = 0;
          yawAnim.stopAnimation((val) => {
            startYawRef.current = val;
          });
          pitchAnim.stopAnimation((val) => {
            startPitchRef.current = val;
          });
        },
        onPanResponderMove: (_evt, gesture) => {
          const list = availableRef.current;
          if (list.length > 1) {
            const delta = gesture.dx - dragAccumRef.current;
            const stepPx = 38;
            if (Math.abs(delta) >= stepPx) {
              const steps = Math.trunc(delta / stepPx);
              dragAccumRef.current += steps * stepPx;
              const idx = list.findIndex((a) => a.deg === currentDegRef.current);
              setCurrentDeg(list[(idx + steps + list.length * 10) % list.length].deg);
            }
            return;
          }

          const nextYaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, startYawRef.current + gesture.dx * 0.25));
          const nextPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, startPitchRef.current - gesture.dy * 0.12));
          yawAnim.setValue(nextYaw);
          pitchAnim.setValue(nextPitch);
          setYawDisplay(Math.round(nextYaw));
        },
        onPanResponderRelease: () => {
          // Stay where user dragged so they can inspect the angle
        },
      }),
    [pitchAnim, yawAnim]
  );

  const resetView = () => {
    setAutoRotate(false);
    setCurrentDeg(0);
    setYawDisplay(0);
    Animated.parallel([
      Animated.spring(yawAnim, { toValue: 0, useNativeDriver: true, friction: 7 }),
      Animated.spring(pitchAnim, { toValue: 0, useNativeDriver: true, friction: 7 }),
    ]).start();
  };

  const rotateY = yawAnim.interpolate({
    inputRange: [-MAX_YAW, MAX_YAW],
    outputRange: [`-${MAX_YAW}deg`, `${MAX_YAW}deg`],
  });
  const rotateX = pitchAnim.interpolate({
    inputRange: [-MAX_PITCH, MAX_PITCH],
    outputRange: [`-${MAX_PITCH}deg`, `${MAX_PITCH}deg`],
  });
  const translateX = yawAnim.interpolate({
    inputRange: [-MAX_YAW, MAX_YAW],
    outputRange: [-10, 10],
  });

  const activeUri =
    angleImages[currentDeg] ??
    (availableAngles.length > 0 ? angleImages[availableAngles[0].deg] : undefined);

  const angleLabel =
    availableAngles.length > 1
      ? `${currentDeg}° • Drag to rotate`
      : yawDisplay === 0
        ? 'Single-photo preview • Drag or tap ▶ Rotate'
        : `${yawDisplay > 0 ? '+' : ''}${yawDisplay}° • Tap to reset`;

  return (
    <View style={[styles.viewerBox, { height }]}>
      <View style={styles.stage} {...panResponder.panHandlers}>
        {activeUri && (
          <Animated.View
            style={[
              styles.card3d,
              availableAngles.length <= 1
                ? {
                    transform: [
                      { perspective: 900 },
                      { rotateY },
                      { rotateX },
                      { translateX },
                    ],
                  }
                : undefined,
            ]}
          >
            <Image
              source={{ uri: activeUri }}
              style={styles.image}
              contentFit="cover"
              transition={140}
            />
          </Animated.View>
        )}
      </View>

      {label && (
        <View style={styles.topLeftBadge}>
          <Text style={styles.badgeText}>{label}</Text>
        </View>
      )}

      <View style={styles.topRightRow}>
        <Pressable
          style={[styles.iconPill, autoRotate && styles.iconPillActive]}
          onPress={() => setAutoRotate((v) => !v)}
        >
          <Text style={styles.badgeText}>{autoRotate ? '⏸ Stop' : '▶ Rotate'}</Text>
        </Pressable>
        {onExpandPress && (
          <Pressable style={styles.iconPill} onPress={onExpandPress}>
            <Text style={styles.badgeText}>⤢</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.bottomOverlay}>
        <Pressable style={styles.angleBadge} onPress={resetView}>
          <Text style={styles.angleBadgeText}>{angleLabel}</Text>
        </Pressable>
      </View>

      {isGenerating && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={colors.primaryLight} />
          <Text style={styles.loadingText}>{generatingLabel}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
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
  card3d: { width: '100%', height: '100%' },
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
  },
  iconPill: {
    backgroundColor: 'rgba(13, 10, 22, 0.80)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.border,
  },
  iconPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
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
    backgroundColor: 'rgba(13, 10, 22, 0.80)',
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
});
