import React, { useMemo, useRef, useState } from 'react';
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

interface InteractiveTiltPreviewProps {
  imageUri: string;
  height?: number;
  label?: string;
  isGenerating?: boolean;
  generatingLabel?: string;
  onExpandPress?: () => void;
}

const MAX_YAW_DEG = 32;
const MAX_PITCH_DEG = 10;

export function InteractiveTiltPreview({
  imageUri,
  height = 320,
  label,
  isGenerating = false,
  generatingLabel = 'Applying hairstyle...',
  onExpandPress,
}: InteractiveTiltPreviewProps) {
  const yawAnim = useRef(new Animated.Value(0)).current;
  const pitchAnim = useRef(new Animated.Value(0)).current;
  const [angleDisplay, setAngleDisplay] = useState(0);
  const startYawRef = useRef(0);
  const startPitchRef = useRef(0);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6,
        onPanResponderGrant: () => {
          yawAnim.stopAnimation((val) => {
            startYawRef.current = val;
          });
          pitchAnim.stopAnimation((val) => {
            startPitchRef.current = val;
          });
        },
        onPanResponderMove: (_evt, gesture) => {
          const nextYaw = Math.max(
            -MAX_YAW_DEG,
            Math.min(MAX_YAW_DEG, startYawRef.current + gesture.dx * 0.25)
          );
          const nextPitch = Math.max(
            -MAX_PITCH_DEG,
            Math.min(MAX_PITCH_DEG, startPitchRef.current - gesture.dy * 0.12)
          );
          yawAnim.setValue(nextYaw);
          pitchAnim.setValue(nextPitch);
          setAngleDisplay(Math.round(nextYaw));
        },
        onPanResponderRelease: () => {
          // Keep gentle angle or softly settle if very close to center
          yawAnim.stopAnimation((val) => {
            if (Math.abs(val) < 4) {
              resetView();
            }
          });
        },
      }),
    [pitchAnim, yawAnim]
  );

  const resetView = () => {
    setAngleDisplay(0);
    Animated.parallel([
      Animated.spring(yawAnim, { toValue: 0, useNativeDriver: true, friction: 7 }),
      Animated.spring(pitchAnim, { toValue: 0, useNativeDriver: true, friction: 7 }),
    ]).start();
  };

  const rotateY = yawAnim.interpolate({
    inputRange: [-MAX_YAW_DEG, MAX_YAW_DEG],
    outputRange: [`-${MAX_YAW_DEG}deg`, `${MAX_YAW_DEG}deg`],
  });
  const rotateX = pitchAnim.interpolate({
    inputRange: [-MAX_PITCH_DEG, MAX_PITCH_DEG],
    outputRange: [`-${MAX_PITCH_DEG}deg`, `${MAX_PITCH_DEG}deg`],
  });
  const translateX = yawAnim.interpolate({
    inputRange: [-MAX_YAW_DEG, MAX_YAW_DEG],
    outputRange: [-10, 10],
  });

  const angleText =
    angleDisplay === 0
      ? 'Front 0° • Drag to tilt'
      : angleDisplay < 0
        ? `Left ${angleDisplay}°`
        : `Right +${angleDisplay}°`;

  return (
    <View style={[styles.wrapper, { height }]}>
      <View style={styles.stage} {...panResponder.panHandlers}>
        <Animated.View
          style={[
            styles.card3d,
            {
              transform: [
                { perspective: 900 },
                { rotateY },
                { rotateX },
                { translateX },
              ],
            },
          ]}
        >
          <Image
            source={{ uri: imageUri }}
            style={styles.image}
            contentFit="cover"
            transition={180}
          />
        </Animated.View>
      </View>

      {label && (
        <View style={styles.topLeftBadge}>
          <Text style={styles.badgeText}>{label}</Text>
        </View>
      )}

      {onExpandPress && (
        <Pressable style={styles.topRightBtn} onPress={onExpandPress}>
          <Text style={styles.badgeText}>Expand ⤢</Text>
        </Pressable>
      )}

      <View style={styles.bottomBar}>
        <Pressable style={styles.anglePill} onPress={resetView}>
          <Text style={styles.angleText}>
            {angleText}
            {angleDisplay !== 0 ? ' • Reset' : ''}
          </Text>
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
  wrapper: {
    width: '100%',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#0A0812',
    borderWidth: 1,
    borderColor: colors.borderAccent,
    position: 'relative',
  },
  stage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card3d: {
    width: '100%',
    height: '100%',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  topLeftBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(13, 10, 22, 0.78)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.borderAccent,
  },
  topRightBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(13, 10, 22, 0.78)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.border,
  },
  badgeText: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '700',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  anglePill: {
    backgroundColor: 'rgba(13, 10, 22, 0.78)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.border,
  },
  angleText: {
    color: colors.primaryLight,
    fontSize: 11,
    fontWeight: '700',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11, 8, 18, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
});
