import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Hairstyle } from '@styleai/shared-types';
import { HairstyleThumb } from '../../src/components/HairstyleThumb';
import {
  BottomSheetModal,
  Card,
  PillBadge,
  PrimaryButton,
  StateBanner,
} from '../../src/components/ui';
import { apiClient } from '../../src/services/api';
import { useAuthStore } from '../../src/state/auth-store';
import { colors, radius, spacing } from '../../src/theme/tokens';

export default function ExploreScreen() {
  const router = useRouter();
  const { setSelectedTryOnHairstyleId } = useAuthStore();
  const [lengthFilter, setLengthFilter] = useState<string>('');
  const [searchText, setSearchText] = useState('');
  const [selectedTrendSlug, setSelectedTrendSlug] = useState<string | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<Hairstyle | null>(null);

  const trendsQuery = useQuery({
    queryKey: ['trends'],
    queryFn: () =>
      apiClient.get<{
        items: Array<{ id: string; slug: string; title: string; subtitle: string; season: string }>;
      }>('/trends'),
  });

  const trendDetailQuery = useQuery({
    queryKey: ['trend-detail', selectedTrendSlug],
    queryFn: () =>
      apiClient.get<{
        collection: { title: string; subtitle: string };
        hairstyles: Hairstyle[];
      }>(`/trends/${selectedTrendSlug}`),
    enabled: !!selectedTrendSlug,
  });

  const stylesQuery = useQuery({
    queryKey: ['explore-styles', lengthFilter, searchText],
    queryFn: () => {
      const params = new URLSearchParams();
      if (lengthFilter) params.set('length', lengthFilter);
      if (searchText.trim()) params.set('search', searchText.trim());
      const qs = params.toString();
      return apiClient.get<{ items: Hairstyle[] }>(`/hairstyles${qs ? `?${qs}` : ''}`);
    },
  });

  const openTryOn = (id: string) => {
    setSelectedTryOnHairstyleId(id);
    setSelectedStyle(null);
    setSelectedTrendSlug(null);
    router.push('/(tabs)/try-on');
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <PillBadge label="Curated Trends" tone="primary" />
      <Text style={styles.title}>Explore Hairstyles</Text>

      <View style={{ gap: 12 }}>
        {(trendsQuery.data?.items ?? []).map((t) => (
          <Pressable key={t.id} onPress={() => setSelectedTrendSlug(t.slug)}>
            <Card style={{ borderColor: colors.borderAccent }}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>{t.title}</Text>
                <PillBadge label={t.season} tone="gold" />
              </View>
              <Text style={styles.muted}>{t.subtitle}</Text>
              <Text style={styles.tapHint}>Tap to view collection →</Text>
            </Card>
          </Pressable>
        ))}

        <TextInput
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Search hairstyles (e.g. fade, bob, curls)..."
          placeholderTextColor={colors.textMuted}
          style={styles.searchInput}
        />

        <View style={styles.filterRow}>
          {['', 'short', 'medium', 'long'].map((len) => (
            <Pressable
              key={len || 'all'}
              onPress={() => setLengthFilter(len)}
              style={[styles.chip, lengthFilter === len && styles.chipActive]}
            >
              <Text style={styles.chipText}>{len || 'All'}</Text>
            </Pressable>
          ))}
        </View>

        {stylesQuery.isLoading && (
          <StateBanner type="info" message="Loading hairstyles..." />
        )}
        {stylesQuery.isError && (
          <StateBanner type="error" message="Could not load hairstyles. Check API connection." />
        )}
        {!stylesQuery.isLoading &&
          !stylesQuery.isError &&
          (stylesQuery.data?.items?.length ?? 0) === 0 && (
            <StateBanner type="info" message="No hairstyles match this filter yet." />
          )}

        {(stylesQuery.data?.items ?? []).map((item) => (
          <Pressable key={item.id} onPress={() => setSelectedStyle(item)}>
            <Card>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <HairstyleThumb uri={item.referenceImageUrl} style={styles.thumb} compact />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.cardTitle}>{item.name}</Text>
                  <Text style={styles.muted} numberOfLines={2}>
                    {item.description}
                  </Text>
                  <Text style={styles.metaText}>
                    {item.length} • {item.maintenance} upkeep • {item.stylingEffortMinutes}m
                  </Text>
                </View>
              </View>
            </Card>
          </Pressable>
        ))}
      </View>

      <BottomSheetModal
        visible={!!selectedTrendSlug}
        onClose={() => setSelectedTrendSlug(null)}
        title={trendDetailQuery.data?.collection.title ?? 'Collection'}
      >
        <View style={{ gap: 12 }}>
          {trendDetailQuery.isLoading && <Text style={styles.muted}>Loading collection...</Text>}
          {trendDetailQuery.data?.collection.subtitle && (
            <Text style={styles.body}>{trendDetailQuery.data.collection.subtitle}</Text>
          )}
          {(trendDetailQuery.data?.hairstyles ?? []).map((hs) => (
            <Card key={hs.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <HairstyleThumb uri={hs.referenceImageUrl} style={styles.thumb} compact />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.cardTitle}>{hs.name}</Text>
                <Text style={styles.muted}>
                  {hs.length} • {hs.maintenance} upkeep
                </Text>
                <PrimaryButton title="Try On" onPress={() => openTryOn(hs.id)} />
              </View>
            </Card>
          ))}
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={!!selectedStyle}
        onClose={() => setSelectedStyle(null)}
        title={selectedStyle?.name ?? 'Hairstyle'}
      >
        {selectedStyle && (
          <View style={{ gap: 12 }}>
            <HairstyleThumb uri={selectedStyle.referenceImageUrl} style={styles.sheetImg} />
            <Text style={styles.body}>{selectedStyle.description}</Text>
            {selectedStyle.stylistNotes ? (
              <StateBanner type="info" message={`Show your barber: ${selectedStyle.stylistNotes}`} />
            ) : null}
            <PrimaryButton title="Try On This Style" onPress={() => openTryOn(selectedStyle.id)} />
          </View>
        )}
      </BottomSheetModal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 40 },
  title: { fontSize: 23, fontWeight: '800', color: colors.text, marginTop: 8, marginBottom: spacing.md },
  searchInput: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  filterRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 12, textTransform: 'capitalize', fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: colors.text, fontWeight: '700', fontSize: 16, flex: 1 },
  body: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  muted: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  metaText: { color: colors.primaryLight, fontSize: 11, fontWeight: '600', textTransform: 'capitalize', marginTop: 4 },
  tapHint: { color: colors.primaryLight, fontSize: 12, fontWeight: '600', marginTop: 6 },
  thumb: { width: 66, height: 66, borderRadius: radius.sm },
  sheetImg: { width: '100%', height: 260, borderRadius: radius.md },
});
