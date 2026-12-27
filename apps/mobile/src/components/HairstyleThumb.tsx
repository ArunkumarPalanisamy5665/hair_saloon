import React from 'react';
import { StyleProp, StyleSheet, Text, View, ImageStyle, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { resolveMediaUrl } from '../services/api';
import { useThemeColors } from '../state/theme-store';
import { radius } from '../theme/tokens';

interface HairstyleThumbProps {
  uri?: string | null;
  style?: StyleProp<ImageStyle & ViewStyle>;
  compact?: boolean;
}

export function HairstyleThumb({ uri, style, compact = false }: HairstyleThumbProps) {
  const c = useThemeColors();
  const trimmed = uri?.trim() ?? '';
  if (!trimmed) {
    return (
      <View
        style={[
          styles.placeholder,
          { backgroundColor: c.surfaceElevated, borderColor: c.border },
          compact && styles.placeholderCompact,
          style,
        ]}
      >
        {compact ? (
          <Ionicons name="person-outline" size={20} color={c.primary} />
        ) : (
          <>
            <Ionicons name="cut-outline" size={22} color={c.textMuted} />
            <Text style={[styles.label, { color: c.textMuted }]} numberOfLines={2}>
              Photo pending
            </Text>
          </>
        )}
      </View>
    );
  }

  return <Image source={{ uri: resolveMediaUrl(trimmed) ?? trimmed }} style={style} contentFit="cover" />;
}

const styles = StyleSheet.create({
  placeholder: {
    borderWidth: 1,
    borderRadius: radius.sm,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
    gap: 4,
  },
  placeholderCompact: {
    padding: 0,
    gap: 0,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
});
