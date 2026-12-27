import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useThemeColors, useThemeStore } from '../state/theme-store';
import { radius } from '../theme/tokens';

interface FaceShapeGuideProps {
  detectedShape?: string | null;
}

const FACE_SHAPES: Array<{
  key: string;
  label: string;
  color: string;
  lightColor?: string;
  traits: string[];
}> = [
  { key: 'oval', label: 'Oval', color: '#4ADE80', lightColor: '#16A34A', traits: ['Balanced ratios', 'Slightly rounded'] },
  { key: 'heart', label: 'Heart', color: '#F87171', lightColor: '#DC2626', traits: ['Wider forehead', 'Pointed chin'] },
  { key: 'square', label: 'Square', color: '#60A5FA', lightColor: '#2563EB', traits: ['Strong jawline', 'Equal widths'] },
  { key: 'round', label: 'Round', color: '#E5E7EB', lightColor: '#4B5563', traits: ['Softer curves', 'Full cheeks'] },
  { key: 'oblong', label: 'Oblong', color: '#FB7185', lightColor: '#E11D48', traits: ['Longer than wide', 'Straight sides'] },
  { key: 'diamond', label: 'Diamond', color: '#FACC15', lightColor: '#CA8A04', traits: ['Wide cheekbones', 'Narrow chin'] },
];

function ShapeGlyph({ shapeKey, color }: { shapeKey: string; color: string }) {
  if (shapeKey === 'oval') {
    return <View style={[styles.glyphBase, { width: 32, height: 42, borderRadius: 16, borderColor: color }]} />;
  }
  if (shapeKey === 'round') {
    return <View style={[styles.glyphBase, { width: 36, height: 36, borderRadius: 18, borderColor: color }]} />;
  }
  if (shapeKey === 'square') {
    return <View style={[styles.glyphBase, { width: 34, height: 34, borderRadius: 4, borderColor: color }]} />;
  }
  if (shapeKey === 'oblong') {
    return <View style={[styles.glyphBase, { width: 26, height: 42, borderRadius: 6, borderColor: color }]} />;
  }
  if (shapeKey === 'diamond') {
    return (
      <View
        style={[
          styles.glyphBase,
          { width: 28, height: 28, borderRadius: 3, borderColor: color, transform: [{ rotate: '45deg' }] },
        ]}
      />
    );
  }
  return (
    <View
      style={[
        styles.glyphBase,
        {
          width: 34,
          height: 36,
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          borderBottomLeftRadius: 28,
          borderBottomRightRadius: 28,
          borderColor: color,
        },
      ]}
    />
  );
}

export function FaceShapeGuide({ detectedShape }: FaceShapeGuideProps) {
  const c = useThemeColors();
  const isLight = useThemeStore((s) => s.mode === 'light');
  const activeKey = detectedShape?.toLowerCase() ?? '';

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.surface, borderColor: c.border },
      ]}
    >
      <Text style={[styles.kicker, { color: c.textMuted }]}>6 TYPES OF FACE SHAPES</Text>
      <View style={styles.grid}>
        {FACE_SHAPES.map((s) => {
          const isMatch = activeKey === s.key;
          const accent = isLight ? (s.lightColor ?? s.color) : s.color;
          return (
            <View
              key={s.key}
              style={[
                styles.cell,
                { backgroundColor: c.surfaceElevated, borderColor: c.border },
                isMatch && {
                  borderColor: accent,
                  borderWidth: 2,
                  backgroundColor: isLight ? `${accent}14` : '#1B182C',
                },
              ]}
            >
              <View style={styles.glyphWrap}>
                <ShapeGlyph shapeKey={s.key} color={accent} />
              </View>
              <Text style={[styles.label, { color: c.text }]}>{s.label}</Text>
              {isMatch && <Text style={[styles.matchTag, { color: accent }]}>YOU</Text>}
              {s.traits.map((t, i) => (
                <Text key={i} style={[styles.trait, { color: c.textMuted }]} numberOfLines={1}>
                  • {t}
                </Text>
              ))}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    textAlign: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  cell: {
    width: '31.3%',
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 8,
    alignItems: 'center',
    gap: 3,
  },
  glyphWrap: {
    height: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
  glyphBase: {
    borderWidth: 2.5,
  },
  label: {
    fontSize: 12,
    fontWeight: '800',
  },
  matchTag: {
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  trait: {
    fontSize: 9.5,
    textAlign: 'center',
  },
});
