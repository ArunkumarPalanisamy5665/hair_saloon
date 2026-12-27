import React, { useMemo, useRef, useState } from 'react';
import {
  Dimensions,
  LayoutChangeEvent,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { colors, radius, spacing } from '../theme/tokens';

interface BeforeAfterSliderProps {
  beforeUri: string;
  afterUri: string;
  height?: number;
  allowFullScreen?: boolean;
  onGestureActiveChange?: (active: boolean) => void;
}

export function BeforeAfterSlider({
  beforeUri,
  afterUri,
  height = 360,
  allowFullScreen = true,
  onGestureActiveChange,
}: BeforeAfterSliderProps) {
  const [containerW, setContainerW] = useState(320);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [loadFailed, setLoadFailed] = useState(false);
  const [fullOpen, setFullOpen] = useState(false);
  const widthRef = useRef(320);
  const gestureCbRef = useRef(onGestureActiveChange);
  gestureCbRef.current = onGestureActiveChange;

  const fullHeight = Math.round(Dimensions.get('window').height * 0.72);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.max(1, e.nativeEvent.layout.width);
    widthRef.current = w;
    setContainerW(w);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_evt, g) => Math.abs(g.dx) > 4,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          gestureCbRef.current?.(true);
          const x = evt.nativeEvent.locationX;
          setSplitRatio(Math.max(0.05, Math.min(0.95, x / widthRef.current)));
        },
        onPanResponderMove: (_evt, g) => {
          const x = g.moveX;
          // Use relative dx safely across platforms by clamping inside [0.05, 0.95]
          if (widthRef.current > 0) {
            setSplitRatio((prev) => {
              const deltaRatio = g.dx / (widthRef.current * 14);
              const next = prev + deltaRatio;
              return Math.max(0.05, Math.min(0.95, Number.isFinite(x) ? next : prev));
            });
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

  const dividerX = Math.round(containerW * splitRatio);

  return (
    <View style={styles.wrapper}>
      <View
        style={[styles.stage, { height }]}
        onLayout={onLayout}
        {...panResponder.panHandlers}
      >
        {loadFailed ? (
          <View style={styles.failedBox}>
            <Text style={styles.failedTitle}>Preview image unavailable</Text>
            <Text style={styles.failedSub}>
              This older result file is no longer accessible on the server. Delete it or try again later.
            </Text>
          </View>
        ) : (
          <>
            {/* AFTER (full base) */}
            <Image
              source={{ uri: afterUri }}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              onError={() => setLoadFailed(true)}
            />

            {/* BEFORE (clipped left half) */}
            <View style={[styles.beforeClip, { width: dividerX }]}>
              <Image
                source={{ uri: beforeUri }}
                style={{ width: containerW, height }}
                contentFit="contain"
                onError={() => setLoadFailed(true)}
              />
            </View>

            <View style={styles.beforeBadge}>
              <Text style={styles.badgeText}>BEFORE</Text>
            </View>
            <View style={styles.afterBadge}>
              <Text style={styles.badgeText}>AFTER</Text>
            </View>

            {/* Divider line & knob */}
            <View style={[styles.dividerLine, { left: dividerX - 1.5 }]}>
              <View style={styles.knob}>
                <Text style={styles.knobText}>||</Text>
              </View>
            </View>
          </>
        )}
      </View>
      <View style={styles.hintRow}>
        <Text style={styles.hint}>← Drag slider to compare →</Text>
        {allowFullScreen && !loadFailed && (
          <Pressable style={styles.fullBtn} onPress={() => setFullOpen(true)}>
            <Text style={styles.fullBtnText}>⤢ Full Preview</Text>
          </Pressable>
        )}
      </View>

      {allowFullScreen && (
        <Modal
          visible={fullOpen}
          animationType="fade"
          transparent={false}
          onRequestClose={() => setFullOpen(false)}
        >
          <View style={styles.fullRoot}>
            <View style={styles.fullHeader}>
              <Pressable onPress={() => setFullOpen(false)} style={styles.fullCloseBtn}>
                <Text style={styles.fullCloseText}>‹ Close</Text>
              </Pressable>
              <Text style={styles.fullTitle}>Full Preview</Text>
              <View style={{ width: 64 }} />
            </View>
            <BeforeAfterSlider
              beforeUri={beforeUri}
              afterUri={afterUri}
              height={fullHeight}
              allowFullScreen={false}
            />
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 6 },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fullBtn: {
    backgroundColor: 'rgba(139, 92, 246, 0.2)',
    borderWidth: 1,
    borderColor: colors.borderAccent,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  fullBtnText: { color: colors.primaryLight, fontSize: 11, fontWeight: '700' },
  fullRoot: {
    flex: 1,
    backgroundColor: '#07060B',
    padding: spacing.md,
    paddingTop: 48,
    justifyContent: 'center',
    gap: 16,
  },
  fullHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fullCloseBtn: { paddingVertical: 6, paddingRight: 12 },
  fullCloseText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  fullTitle: { color: '#fff', fontSize: 18, fontWeight: '800' },
  stage: {
    width: '100%',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#0A0812',
    borderWidth: 1,
    borderColor: colors.borderAccent,
    position: 'relative',
  },
  beforeClip: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  beforeBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(15, 13, 24, 0.80)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  afterBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: 'rgba(15, 13, 24, 0.80)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  dividerLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  knob: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  knobText: { color: '#111', fontSize: 12, fontWeight: '900' },
  hint: { color: colors.textMuted, fontSize: 11, textAlign: 'center' },
  failedBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 6,
  },
  failedTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  failedSub: { color: colors.textMuted, fontSize: 12, textAlign: 'center', lineHeight: 18 },
});
