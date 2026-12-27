import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Hairstyle } from '@styleai/shared-types';
import {
  BottomSheetModal,
  Card,
  FieldInput,
  PillBadge,
  PrimaryButton,
  StateBanner,
} from '../../src/components/ui';
import { apiClient } from '../../src/services/api';
import { useAuthStore } from '../../src/state/auth-store';
import { colors, radius, spacing } from '../../src/theme/tokens';

type ExploreSection = 'trends' | 'salons' | 'community';

export default function ExploreScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, setSelectedTryOnHairstyleId } = useAuthStore();
  const [section, setSection] = useState<ExploreSection>('trends');
  const [lengthFilter, setLengthFilter] = useState<string>('');
  const [searchText, setSearchText] = useState('');
  const [postCaption, setPostCaption] = useState('');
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

  const salonsQuery = useQuery({
    queryKey: ['salons'],
    queryFn: () =>
      apiClient.get<{
        items: Array<{
          id: string;
          name: string;
          city: string;
          address: string;
          openingHours: string;
          verifiedBusiness: boolean;
          services: Array<{ id: string; name: string; priceCents: number; currency: string; durationMinutes: number }>;
        }>;
      }>('/salons'),
    enabled: section === 'salons',
  });

  const communityQuery = useQuery({
    queryKey: ['community-posts'],
    queryFn: () =>
      apiClient.get<{
        items: Array<{ id: string; caption: string; authorName: string; likesCount: number }>;
      }>('/community/posts'),
    enabled: section === 'community',
  });

  const createPost = useMutation({
    mutationFn: () =>
      apiClient.post('/community/posts', {
        caption: postCaption.trim(),
        explicitPublicConsent: true,
      }),
    onSuccess: () => {
      setPostCaption('');
      qc.invalidateQueries({ queryKey: ['community-posts'] });
    },
  });

  const likePost = useMutation({
    mutationFn: (postId: string) => apiClient.post(`/community/posts/${postId}/like`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['community-posts'] }),
  });

  const bookSalon = useMutation({
    mutationFn: ({ salonId, serviceId }: { salonId: string; serviceId: string }) =>
      apiClient.post('/bookings', {
        salonId,
        serviceId,
        scheduledFor: new Date(Date.now() + 86400 * 1000 * 2).toISOString(),
        notes: 'Booked via StyleAI',
      }),
  });

  const openTryOn = (id: string) => {
    setSelectedTryOnHairstyleId(id);
    setSelectedStyle(null);
    setSelectedTrendSlug(null);
    router.push('/(tabs)/try-on');
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <PillBadge label="Trends • Salons • Community" tone="primary" />
      <Text style={styles.title}>Explore Styles & Services</Text>

      <View style={styles.tabs}>
        {(['trends', 'salons', 'community'] as ExploreSection[]).map((s) => (
          <Pressable
            key={s}
            onPress={() => setSection(s)}
            style={[styles.tab, section === s && styles.tabActive]}
          >
            <Text style={[styles.tabText, section === s && styles.tabTextActive]}>{s}</Text>
          </Pressable>
        ))}
      </View>

      {section === 'trends' && (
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

          {(stylesQuery.data?.items ?? []).map((item) => (
            <Pressable key={item.id} onPress={() => setSelectedStyle(item)}>
              <Card>
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <Image
                    source={{ uri: item.referenceImageUrl }}
                    style={styles.thumb}
                    contentFit="cover"
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{item.name}</Text>
                    <Text style={styles.muted} numberOfLines={2}>
                      {item.description}
                    </Text>
                  </View>
                </View>
              </Card>
            </Pressable>
          ))}
        </View>
      )}

      {section === 'salons' && (
        <View style={{ gap: 12 }}>
          {bookSalon.isSuccess && (
            <StateBanner type="success" message="Appointment request submitted! The salon will confirm your slot." />
          )}
          {(salonsQuery.data?.items ?? []).map((s) => (
            <Card key={s.id} style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>{s.name}</Text>
                {s.verifiedBusiness && <PillBadge label="Verified" tone="success" />}
              </View>
              <Text style={styles.muted}>
                {s.city} • {s.address}
              </Text>
              <Text style={styles.muted}>{s.openingHours}</Text>
              {s.services.map((svc) => (
                <PrimaryButton
                  key={svc.id}
                  title={`Book ${svc.name} (${svc.currency} ${Math.round(svc.priceCents / 100)} • ${svc.durationMinutes}m)`}
                  variant="outline"
                  onPress={() => bookSalon.mutate({ salonId: s.id, serviceId: svc.id })}
                  disabled={!user}
                />
              ))}
            </Card>
          ))}
        </View>
      )}

      {section === 'community' && (
        <View style={{ gap: 12 }}>
          {user && (
            <Card>
              <FieldInput
                label="Share an opt-in style update"
                value={postCaption}
                onChangeText={setPostCaption}
                placeholder="Trying a textured crop this week..."
              />
              <PrimaryButton
                title="Post Publicly (Opt-In)"
                onPress={() => createPost.mutate()}
                loading={createPost.isPending}
                disabled={!postCaption.trim()}
              />
            </Card>
          )}
          {(communityQuery.data?.items ?? []).length === 0 ? (
            <StateBanner
              type="info"
              message="No public posts yet. Community sharing is opt-in and private by default."
            />
          ) : (
            (communityQuery.data?.items ?? []).map((p) => (
              <Card key={p.id} style={{ gap: 6 }}>
                <Text style={styles.cardTitle}>{p.authorName}</Text>
                <Text style={styles.body}>{p.caption}</Text>
                <View style={styles.rowBetween}>
                  <Text style={styles.muted}>{p.likesCount} likes</Text>
                  {user && (
                    <Pressable onPress={() => likePost.mutate(p.id)} style={styles.likeBtn}>
                      <Text style={styles.likeBtnText}>♥ Like</Text>
                    </Pressable>
                  )}
                </View>
              </Card>
            ))
          )}
        </View>
      )}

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
              <Image source={{ uri: hs.referenceImageUrl }} style={styles.thumb} contentFit="cover" />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.cardTitle}>{hs.name}</Text>
                <Text style={styles.muted}>{hs.length} • {hs.maintenance}</Text>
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
            <Image
              source={{ uri: selectedStyle.referenceImageUrl }}
              style={styles.sheetImg}
              contentFit="cover"
            />
            <Text style={styles.body}>{selectedStyle.description}</Text>
            {selectedStyle.stylistNotes ? (
              <StateBanner type="info" message={`Stylist tip: ${selectedStyle.stylistNotes}`} />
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
  title: { fontSize: 23, fontWeight: '800', color: colors.text, marginTop: 8, marginBottom: spacing.sm },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: spacing.md },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabText: { color: colors.textMuted, fontWeight: '700', textTransform: 'capitalize', fontSize: 13 },
  tabTextActive: { color: '#fff' },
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
  tapHint: { color: colors.primaryLight, fontSize: 12, fontWeight: '600', marginTop: 6 },
  thumb: { width: 66, height: 66, borderRadius: radius.sm },
  sheetImg: { width: '100%', height: 220, borderRadius: radius.md },
  likeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.primaryMuted,
  },
  likeBtnText: { color: colors.primaryLight, fontSize: 12, fontWeight: '700' },
});
