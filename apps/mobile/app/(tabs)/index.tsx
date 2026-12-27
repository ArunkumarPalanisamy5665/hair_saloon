import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Hairstyle, RecommendationItem } from '@styleai/shared-types';
import { HairstyleThumb } from '../../src/components/HairstyleThumb';
import { HomeBannerAd } from '../../src/components/HomeBannerAd';
import {
  BottomSheetModal,
  Card,
  PillBadge,
  PrimaryButton,
  StateBanner,
} from '../../src/components/ui';
import { apiClient } from '../../src/services/api';
import { useAuthStore } from '../../src/state/auth-store';
import { useThemeColors } from '../../src/state/theme-store';
import { radius, spacing, ThemeColors } from '../../src/theme/tokens';

export default function HomeScreen() {
  const router = useRouter();
  const c = useThemeColors();
  const styles = useMemo(() => createStyles(c), [c]);
  const { user, isGuest, activeFaceShape, setSelectedTryOnHairstyleId } = useAuthStore();
  const [selectedStyle, setSelectedStyle] = useState<Hairstyle | null>(null);

  const catalogueQuery = useQuery({
    queryKey: ['home-hairstyles'],
    queryFn: () => apiClient.get<{ items: Hairstyle[] }>('/hairstyles?limit=12'),
  });

  const recsQuery = useQuery({
    queryKey: ['home-recs', activeFaceShape],
    queryFn: () =>
      apiClient.post<{ items: RecommendationItem[] }>('/recommendations', {
        faceShape: (activeFaceShape as 'oval') ?? undefined,
        limit: 4,
      }),
    enabled: !!user,
  });

  const subQuery = useQuery({
    queryKey: ['subscription-me'],
    queryFn: () =>
      apiClient.get<{ subscription: { plan: string; creditsBalance: number } | null }>(
        '/subscriptions/me'
      ),
    enabled: !!user,
  });

  const openTryOnWithStyle = (styleId: string) => {
    setSelectedTryOnHairstyleId(styleId);
    setSelectedStyle(null);
    router.push('/(tabs)/try-on');
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: c.bg }]}
      contentContainerStyle={[styles.content, { paddingBottom: 112 }]}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <PillBadge label={user ? 'Personal Studio' : 'Guest Mode'} tone="primary" />
          <Text style={styles.greeting}>
            {user ? `Welcome back, ${user.displayName}` : 'Discover StyleAI'}
          </Text>
          <Text style={styles.sub}>Analyse • Recommend • Try On • Save • Track</Text>
        </View>
      </View>

      {isGuest && (
        <StateBanner
          type="info"
          message="Browsing as Guest. Sign in to unlock private face analysis, AI virtual try-on, and saved looks."
        />
      )}

      <Card style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <Text style={styles.cardTitle}>Your AI Style Journey</Text>
          {activeFaceShape && <PillBadge label={`${activeFaceShape} face`} tone="gold" />}
        </View>
        <Text style={styles.cardBody}>
          {activeFaceShape
            ? `Your latest portrait analysis indicates ${activeFaceShape} proportions. Tap any recommended look below to preview it on your photo.`
            : 'Scan a portrait to measure your facial proportions and unlock tailored hairstyle recommendations.'}
        </Text>
        <View style={styles.rowBtns}>
          <View style={{ flex: 1 }}>
            <PrimaryButton title="Scan Face" onPress={() => router.push('/(tabs)/analyse')} />
          </View>
          <View style={{ flex: 1 }}>
            <PrimaryButton
              title="Open Try-On"
              variant="outline"
              onPress={() => router.push('/(tabs)/try-on')}
            />
          </View>
        </View>
      </Card>

      {user && subQuery.data?.subscription && (
        <View style={styles.statsRow}>
          <Card style={styles.statCard}>
            <Text style={styles.statLabel}>AI Credits</Text>
            <Text style={styles.statValue}>{subQuery.data.subscription.creditsBalance}</Text>
            <Text style={styles.statMeta}>{subQuery.data.subscription.plan.replace('_', ' ')}</Text>
          </Card>
          <Card style={styles.statCard}>
            <Text style={styles.statLabel}>Face Shape</Text>
            <Text style={[styles.statValue, { textTransform: 'capitalize' }]}>
              {activeFaceShape ?? 'Not scanned'}
            </Text>
            <Text style={styles.statMeta}>Tap Analyse to update</Text>
          </Card>
        </View>
      )}

      <HomeBannerAd />

      {user && (recsQuery.data?.items?.length ?? 0) > 0 && (
        <>
          <Text style={styles.sectionTitle}>
            {activeFaceShape ? `Recommended for ${activeFaceShape}` : 'Top Picks for You'}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {recsQuery.data!.items.map(({ hairstyle, score, reasons }) => (
              <Pressable key={hairstyle.id} onPress={() => setSelectedStyle(hairstyle)}>
                <Card style={styles.recCard}>
                  <HairstyleThumb uri={hairstyle.referenceImageUrl} style={styles.recThumb} />
                  {activeFaceShape && <PillBadge label={`${score}% match`} tone="success" />}
                  <Text style={styles.styleName} numberOfLines={1}>{hairstyle.name}</Text>
                  <Text style={styles.reasonHint} numberOfLines={2}>{reasons[0]}</Text>
                </Card>
              </Pressable>
            ))}
          </ScrollView>
        </>
      )}

      <Text style={styles.sectionTitle}>Hairstyle Catalogue</Text>
      {catalogueQuery.isLoading && <Text style={styles.muted}>Loading styles...</Text>}
      {catalogueQuery.isError && (
        <StateBanner type="error" message="Could not load catalogue. Check API connection." />
      )}

      <View style={styles.grid}>
        {(catalogueQuery.data?.items ?? []).map((item) => (
          <Pressable
            key={item.id}
            style={styles.gridItem}
            onPress={() => setSelectedStyle(item)}
          >
            <Card style={styles.styleCard}>
              <HairstyleThumb uri={item.referenceImageUrl} style={styles.thumb} />
              <Text style={styles.styleName} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.styleMeta}>
                {item.length} • {item.maintenance} • {item.stylingEffortMinutes}m
              </Text>
            </Card>
          </Pressable>
        ))}
      </View>

      <BottomSheetModal
        visible={!!selectedStyle}
        onClose={() => setSelectedStyle(null)}
        title={selectedStyle?.name ?? 'Hairstyle'}
      >
        {selectedStyle && (
          <View style={{ gap: 12 }}>
            <HairstyleThumb uri={selectedStyle.referenceImageUrl} style={styles.sheetImg} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <PillBadge label={selectedStyle.length} tone="primary" />
              <PillBadge label={`${selectedStyle.maintenance} upkeep`} tone="gold" />
              <PillBadge label={`${selectedStyle.stylingEffortMinutes} min style`} tone="neutral" />
            </View>
            <Text style={styles.cardBody}>{selectedStyle.description}</Text>
            {selectedStyle.stylistNotes ? (
              <StateBanner type="info" message={`Stylist tip: ${selectedStyle.stylistNotes}`} />
            ) : null}
            <Text style={styles.statMeta}>
              Compatible face shapes: {selectedStyle.compatibleFaceShapes.join(', ')}
            </Text>
            <PrimaryButton
              title="Try On This Hairstyle"
              onPress={() => openTryOnWithStyle(selectedStyle.id)}
            />
          </View>
        )}
      </BottomSheetModal>
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 40 },
  headerRow: { marginBottom: spacing.md },
  greeting: { fontSize: 26, fontWeight: '800', color: colors.text, marginTop: 8 },
  sub: { fontSize: 12, color: colors.textMuted, marginTop: 4, letterSpacing: 0.3 },
  heroCard: {
    marginTop: spacing.xs,
    gap: spacing.sm,
    borderColor: colors.borderAccent,
    backgroundColor: colors.surfaceElevated,
  },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  cardBody: { fontSize: 14, color: colors.textSecondary, lineHeight: 20 },
  rowBtns: { flexDirection: 'row', gap: 10, marginTop: 6 },
  statsRow: { flexDirection: 'row', gap: 12, marginTop: spacing.md },
  statCard: { flex: 1, gap: 4 },
  statLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  statValue: { color: colors.text, fontSize: 20, fontWeight: '800' },
  statMeta: { color: colors.textMuted, fontSize: 12, textTransform: 'capitalize' },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  muted: { color: colors.textMuted, fontSize: 14 },
  recCard: { width: 170, padding: 10, gap: 6 },
  recThumb: { width: '100%', height: 120, borderRadius: radius.sm },
  reasonHint: { color: colors.textMuted, fontSize: 11, lineHeight: 15 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  gridItem: { width: '48.5%' },
  styleCard: { padding: 10, gap: 6 },
  thumb: { width: '100%', height: 135, borderRadius: radius.sm },
  styleName: { color: colors.text, fontWeight: '700', fontSize: 14 },
  styleMeta: { color: colors.textMuted, fontSize: 11, textTransform: 'capitalize' },
  sheetImg: { width: '100%', height: 240, borderRadius: radius.md },
  });
