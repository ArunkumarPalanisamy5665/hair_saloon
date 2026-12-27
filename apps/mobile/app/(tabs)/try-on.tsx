import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  BeardStyle,
  Hairstyle,
  RecommendationItem,
  TryOnJobResponse,
} from '@styleai/shared-types';
import { BeforeAfterSlider } from '../../src/components/BeforeAfterSlider';
import { CopyStyleSheet } from '../../src/components/CopyStyleSheet';
import { FaceConsentModal } from '../../src/components/FaceConsentModal';
import { HairstyleThumb } from '../../src/components/HairstyleThumb';
import {
  BottomSheetModal,
  Card,
  PillBadge,
  PrimaryButton,
  StateBanner,
} from '../../src/components/ui';
import { usePortraitPicker } from '../../src/hooks/usePortraitPicker';
import { apiClient, resolveMediaUrl } from '../../src/services/api';
import { showRewardedAdGate } from '../../src/services/rewarded-ad';
import { useAuthStore } from '../../src/state/auth-store';
import { useThemeColors } from '../../src/state/theme-store';
import { radius, spacing, ThemeColors } from '../../src/theme/tokens';

type StudioMode = 'hairstyle' | 'beard' | 'hair_colour';
type StylePref = 'all' | 'masculine' | 'feminine' | 'unisex';
type LengthFilter = 'all' | 'short' | 'medium' | 'long';
type TextureFilter = 'any' | 'straight' | 'wavy' | 'curly' | 'coily';
type UpkeepFilter = 'all' | 'low' | 'medium' | 'high';
type BeardCategoryFilter = 'all' | 'short' | 'full' | 'stubble' | 'goatee' | 'moustache' | 'clean';

const HAIR_COLOR_SWATCHES = [
  { id: 'natural-black', name: 'Natural Black', hex: '#141416' },
  { id: 'dark-brown', name: 'Dark Brown', hex: '#2B1D16' },
  { id: 'medium-brown', name: 'Medium Brown', hex: '#523424' },
  { id: 'light-brown', name: 'Light Brown', hex: '#865D41' },
  { id: 'ash-brown', name: 'Ash Brown', hex: '#6E6256' },
  { id: 'honey-blonde', name: 'Honey Blonde', hex: '#BA8B4A' },
  { id: 'strawberry-blonde', name: 'Strawberry Blonde', hex: '#C67B52' },
  { id: 'auburn', name: 'Auburn', hex: '#7A2F1B' },
  { id: 'balayage-ombre', name: 'Balayage / Ombre', hex: '#9D7348' },
  { id: 'platinum-blonde', name: 'Platinum Blonde', hex: '#DFD8CC' },
  { id: 'golden-blonde', name: 'Golden Blonde', hex: '#C9A255' },
  { id: 'ash-blonde', name: 'Ash Blonde', hex: '#B4A99A' },
  { id: 'copper-red', name: 'Copper Red', hex: '#A4441F' },
  { id: 'vibrant-red', name: 'Vibrant Red', hex: '#8E1E20' },
  { id: 'burgundy', name: 'Burgundy', hex: '#4E182B' },
];

export default function TryOnScreen() {
  const qc = useQueryClient();
  const c = useThemeColors();
  const colors = c;
  const styles = useMemo(() => createStyles(c), [c]);
  const {
    user,
    activeSourceAssetId,
    activeSourcePreviewUri,
    activeFaceShape,
    selectedTryOnHairstyleId,
    setSelectedTryOnHairstyleId,
  } = useAuthStore();
  const { pickAndProcess, loading: pickingPhoto, step: pickStep, error: pickError } = usePortraitPicker();

  const [mode, setMode] = useState<StudioMode>('hairstyle');
  const [stylePref, setStylePref] = useState<StylePref>('all');
  const [lengthFilter, setLengthFilter] = useState<LengthFilter>('all');
  const [textureFilter, setTextureFilter] = useState<TextureFilter>('any');
  const [beardUpkeep, setBeardUpkeep] = useState<UpkeepFilter>('all');
  const [beardCategory, setBeardCategory] = useState<BeardCategoryFilter>('all');
  const [includeMoustache, setIncludeMoustache] = useState<boolean>(true);
  const [adLoading, setAdLoading] = useState<boolean>(false);
  const [rewardMessage, setRewardMessage] = useState<string | null>(null);

  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(selectedTryOnHairstyleId);
  const [selectedColourHex, setSelectedColourHex] = useState<string>('#523424');
  const [selectedBeardSlug, setSelectedBeardSlug] = useState<string>('short-boxed-beard');
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [sliderDragging, setSliderDragging] = useState(false);

  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  const [copySheetOpen, setCopySheetOpen] = useState(false);
  const [pendingPickSource, setPendingPickSource] = useState<'camera' | 'library' | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    if (selectedTryOnHairstyleId) {
      setSelectedStyleId(selectedTryOnHairstyleId);
      setMode('hairstyle');
    }
  }, [selectedTryOnHairstyleId]);

  const recsQuery = useQuery({
    queryKey: ['tryon-recs', activeFaceShape, stylePref, lengthFilter, textureFilter],
    queryFn: () =>
      apiClient.post<{ items: RecommendationItem[] }>('/recommendations', {
        faceShape: (activeFaceShape as 'oval') ?? undefined,
        stylePreference: stylePref,
        preferredLength: lengthFilter === 'all' ? undefined : lengthFilter,
        hairTexture: textureFilter,
        limit: 12,
      }),
    enabled: !!user,
  });

  const catalogueFallbackQuery = useQuery({
    queryKey: ['tryon-catalogue', stylePref, lengthFilter, textureFilter],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '12' });
      if (stylePref !== 'all') qs.set('stylePreference', stylePref);
      if (lengthFilter !== 'all') qs.set('length', lengthFilter);
      if (textureFilter !== 'any') qs.set('texture', textureFilter);
      return apiClient.get<{ items: Hairstyle[] }>(`/hairstyles?${qs.toString()}`);
    },
    enabled: !user,
  });

  const beardsQuery = useQuery({
    queryKey: ['beard-presets'],
    queryFn: () => apiClient.get<{ items: BeardStyle[] }>('/try-ons/presets/beards'),
  });

  const historyQuery = useQuery({
    queryKey: ['tryon-history'],
    queryFn: () => apiClient.get<{ items: TryOnJobResponse[] }>('/try-ons'),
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

  const creditsBalance = subQuery.data?.subscription?.creditsBalance ?? 0;

  const handleWatchAdForCredit = async () => {
    if (adLoading) return;
    setRewardMessage(null);
    setAdLoading(true);
    try {
      const { earned } = await showRewardedAdGate();
      if (!earned) {
        setRewardMessage('Please finish watching the video to earn +1 credit.');
        return;
      }
      await apiClient.post('/subscriptions/me/reward-credit', { adsWatched: 1 });
      setRewardMessage('You earned +1 credit!');
      void qc.invalidateQueries({ queryKey: ['subscription-me'] });
    } catch (err: unknown) {
      setRewardMessage(err instanceof Error ? err.message : 'Unable to grant credit right now.');
    } finally {
      setAdLoading(false);
    }
  };

  const jobQuery = useQuery({
    queryKey: ['tryon-job', activeJobId],
    queryFn: () => apiClient.get<TryOnJobResponse>(`/try-ons/${activeJobId}`),
    enabled: !!activeJobId,
    refetchInterval: (query) => {
      const st = query.state.data?.status;
      return st === 'succeeded' || st === 'failed' || st === 'cancelled' ? false : 1200;
    },
  });

  const submitTryOn = useMutation({
    mutationFn: async () => {
      // Only show a rewarded ad before generating if the user has 0 credits left.
      if (creditsBalance < 1) {
        const { earned } = await showRewardedAdGate();
        if (!earned) {
          throw new Error('Watch the ad to earn 1 credit before generating.');
        }
        await apiClient.post('/subscriptions/me/reward-credit', { adsWatched: 1 });
        void qc.invalidateQueries({ queryKey: ['subscription-me'] });
      }
      return apiClient.post<TryOnJobResponse>('/try-ons', {
        sourceAssetId: activeSourceAssetId,
        type: mode,
        hairstyleId: mode === 'hairstyle' ? selectedStyleId ?? undefined : undefined,
        hairColourHex: mode === 'hair_colour' ? selectedColourHex : undefined,
        colourIntensity: mode === 'hair_colour' ? 0.72 : undefined,
        beardStyleSlug:
          mode === 'beard'
            ? includeMoustache && selectedBeardSlug !== 'clean-shaven' && selectedBeardSlug !== 'tailored-moustache'
              ? `${selectedBeardSlug}+moustache`
              : selectedBeardSlug
            : undefined,
        useAiProvider: false,
        idempotencyKey: `mob-${Date.now()}-${mode}`,
      });
    },
    onSuccess: (job) => {
      setActiveJobId(job.id);
      setSaveMessage(null);
      void qc.invalidateQueries({ queryKey: ['subscription-me'] });
      void qc.invalidateQueries({ queryKey: ['tryon-history'] });
    },
  });

  const saveLookMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/saved-looks', {
        title: `StyleAI ${mode.replace('_', ' ')} Look`,
        collectionName: 'Favourites',
        hairstyleId: selectedStyleId ?? undefined,
        tryOnJobId: activeJobId ?? undefined,
      }),
    onSuccess: () => {
      setSaveMessage('Saved to Your Creations in Profile!');
      void qc.invalidateQueries({ queryKey: ['saved-looks'] });
    },
  });

  const deleteJobMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/try-ons/${id}`),
    onSuccess: () => {
      setActiveJobId(null);
      void qc.invalidateQueries({ queryKey: ['tryon-history'] });
    },
  });

  const handlePickPhoto = (source: 'camera' | 'library') => {
    setPhotoSheetOpen(false);
    setPendingPickSource(source);
  };

  const handleConsentAgreeAndPick = async () => {
    const source = pendingPickSource;
    setPendingPickSource(null);
    if (!source) return;
    await pickAndProcess(source, { runFaceAnalysis: true, consentConfirmed: true });
    void qc.invalidateQueries({ queryKey: ['tryon-recs'] });
  };

  const handleShareLook = async (resultImageUrl?: string | null) => {
    if (!resultImageUrl) return;
    try {
      await showRewardedAdGate();
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        setSaveMessage('Sharing is not supported on this device.');
        return;
      }
      const remoteUrl = resolveMediaUrl(resultImageUrl);
      if (!remoteUrl) return;
      const localPath = `${FileSystem.cacheDirectory}styleai-look-${Date.now()}.jpg`;
      await FileSystem.downloadAsync(remoteUrl, localPath);
      await Sharing.shareAsync(localPath, {
        mimeType: 'image/jpeg',
        dialogTitle: 'Share StyleAI Preview',
      });
    } catch {
      // ignore cancel
    }
  };

  const styleOptions = user
    ? (recsQuery.data?.items ?? []).map((r) => ({ style: r.hairstyle, score: r.score, reasons: r.reasons }))
    : (catalogueFallbackQuery.data?.items ?? []).map((s) => ({ style: s, score: null as number | null, reasons: [] as string[] }));

  const filteredBeards = (beardsQuery.data?.items ?? []).filter((b) => {
    const upkeepOk = beardUpkeep === 'all' ? true : b.maintenance === beardUpkeep;
    const catOk = beardCategory === 'all' ? true : b.category === beardCategory;
    return upkeepOk && catOk;
  });

  const currentJob = jobQuery.data;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: c.bg }]}
      contentContainerStyle={[styles.content, { paddingBottom: 112 }]}
      scrollEnabled={!sliderDragging}
    >
      {/* Editorial Header + Mode Toggle Icons */}
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: c.text }]}>Styling Studio</Text>
        <View style={styles.iconToggleRow}>
          {(
            [
              { key: 'hairstyle', icon: 'cut-outline' },
              { key: 'beard', icon: 'happy-outline' },
              { key: 'hair_colour', icon: 'color-palette-outline' },
            ] as const
          ).map((item) => (
            <Pressable
              key={item.key}
              onPress={() => setMode(item.key)}
              style={[styles.iconCircle, mode === item.key && styles.iconCircleActive]}
            >
              <Ionicons
                name={item.icon}
                size={18}
                color={mode === item.key ? '#fff' : c.text}
              />
            </Pressable>
          ))}
        </View>
      </View>

      {/* Portrait Bar */}
      <Card style={styles.portraitBar}>
        <HairstyleThumb uri={activeSourcePreviewUri} style={styles.miniAvatar} compact />
        <View style={{ flex: 1 }}>
          <Text style={styles.styleName}>
            {activeSourceAssetId ? 'Portrait Ready' : 'No Portrait Selected'}
          </Text>
          <Text style={styles.muted}>
            {activeFaceShape ? `Shape: ${activeFaceShape.toUpperCase()}` : 'Add a selfie to personalize ranking'}
          </Text>
        </View>
        <PrimaryButton
          title={activeSourceAssetId ? 'Change' : 'Add Photo'}
          variant="outline"
          onPress={() => setPhotoSheetOpen(true)}
          loading={pickingPhoto}
        />
      </Card>

      {pickStep && <StateBanner type="info" message={pickStep} />}
      {pickError && <StateBanner type="error" message={pickError} />}

      {/* HAIR STUDIO (2-col grid + Upload Reference tile + filters) */}
      {mode === 'hairstyle' && (
        <View style={{ gap: 12 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillRow}>
            {(['all', 'masculine', 'feminine', 'unisex'] as StylePref[]).map((p) => (
              <Pressable
                key={p}
                onPress={() => setStylePref(p)}
                style={[styles.filterPill, p !== 'all' && stylePref === p && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillText, p !== 'all' && stylePref === p && styles.filterPillTextActive]}>
                  {p === 'all' ? 'Style ▾' : p}
                </Text>
              </Pressable>
            ))}
            {(['all', 'short', 'medium', 'long'] as LengthFilter[]).map((l) => (
              <Pressable
                key={`len-${l}`}
                onPress={() => setLengthFilter(l)}
                style={[styles.filterPill, l !== 'all' && lengthFilter === l && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillText, l !== 'all' && lengthFilter === l && styles.filterPillTextActive]}>
                  {l === 'all' ? 'Length ▾' : l}
                </Text>
              </Pressable>
            ))}
            {(['any', 'straight', 'wavy', 'curly', 'coily'] as TextureFilter[]).map((t) => (
              <Pressable
                key={`tex-${t}`}
                onPress={() => setTextureFilter(t)}
                style={[styles.filterPill, t !== 'any' && textureFilter === t && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillText, t !== 'any' && textureFilter === t && styles.filterPillTextActive]}>
                  {t === 'any' ? 'Type ▾' : t}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          <View style={styles.grid2}>
            {/* + Upload Reference card (Copy Hairstyle dual-upload screen) */}
            <Pressable style={styles.gridCell} onPress={() => setCopySheetOpen(true)}>
              <View style={styles.uploadRefCard}>
                <Text style={styles.plusBig}>+</Text>
                <Text style={styles.uploadRefLabel}>Upload Reference</Text>
              </View>
            </Pressable>

            {styleOptions.map(({ style, score }) => {
              const selected = selectedStyleId === style.id;
              return (
                <Pressable
                  key={style.id}
                  style={styles.gridCell}
                  onPress={() => {
                    setSelectedStyleId(style.id);
                    setSelectedTryOnHairstyleId(style.id);
                    submitTryOn.reset();
                  }}
                >
                  <View style={[styles.studioCard, selected && styles.studioCardActive]}>
                    <HairstyleThumb uri={style.referenceImageUrl} style={styles.studioCardImg} />
                    <Text style={styles.studioCardLabel} numberOfLines={1}>
                      {style.name}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* BEARD & MOUSTACHE STUDIO (category + upkeep filters + moustache toggle) */}
      {mode === 'beard' && (
        <View style={{ gap: 12 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillRow}>
            {(
              [
                { key: 'all', label: 'All Styles' },
                { key: 'short', label: 'Short Beard' },
                { key: 'full', label: 'Full Beard' },
                { key: 'stubble', label: 'Stubble' },
                { key: 'goatee', label: 'Goatee' },
                { key: 'moustache', label: 'Moustache (Meesai)' },
                { key: 'clean', label: 'Clean' },
              ] as const
            ).map((c) => (
              <Pressable
                key={c.key}
                onPress={() => setBeardCategory(c.key)}
                style={[styles.filterPill, beardCategory === c.key && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillText, beardCategory === c.key && styles.filterPillTextActive]}>
                  {c.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillRow}>
            {(['all', 'low', 'medium', 'high'] as UpkeepFilter[]).map((u) => (
              <Pressable
                key={u}
                onPress={() => setBeardUpkeep(u)}
                style={[styles.filterPill, beardUpkeep === u && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillText, beardUpkeep === u && styles.filterPillTextActive]}>
                  {u === 'all' ? 'All Upkeep' : `${u} upkeep`}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          <Pressable
            onPress={() => setIncludeMoustache((v) => !v)}
            style={[
              styles.moustacheToggle,
              includeMoustache && styles.moustacheToggleActive,
            ]}
          >
            <Ionicons
              name={includeMoustache ? 'checkbox' : 'square-outline'}
              size={20}
              color={includeMoustache ? colors.primaryLight : colors.textMuted}
            />
            <Text style={styles.moustacheToggleText}>
              Apply Moustache (Meesai) together with beard
            </Text>
          </Pressable>

          <View style={styles.grid2}>
            {filteredBeards.map((b) => {
              const active = selectedBeardSlug === b.slug;
              return (
                <Pressable
                  key={b.slug}
                  style={styles.gridCell}
                  onPress={() => setSelectedBeardSlug(b.slug)}
                >
                  <View style={[styles.beardCard, active && styles.studioCardActive]}>
                    <View style={styles.beardIconRing}>
                      <Ionicons name="person-outline" size={22} color={colors.primaryLight} />
                    </View>
                    <Text style={styles.styleName} numberOfLines={1}>{b.name}</Text>
                    <Text style={styles.muted} numberOfLines={2}>{b.description}</Text>
                    <PillBadge label={`${b.maintenance} upkeep`} tone="neutral" />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* HAIR COLORS (3-col 15-shade swatch grid) */}
      {mode === 'hair_colour' && (
        <View style={{ gap: 12 }}>
          <Text style={styles.sectionTitle}>Hair Colors</Text>
          <View style={styles.colorGrid3}>
            {HAIR_COLOR_SWATCHES.map((sw) => {
              const active = selectedColourHex === sw.hex;
              return (
                <Pressable
                  key={sw.id}
                  style={[styles.colorCell, active && styles.colorCellActive]}
                  onPress={() => setSelectedColourHex(sw.hex)}
                >
                  <View style={[styles.colorSwatchBox, { backgroundColor: sw.hex }]}>
                    {/* Subtle glossy diagonal sheen bar so swatches look rich and clean */}
                    <View style={styles.sheenHighlight} />
                  </View>
                  <Text style={styles.colorLabel} numberOfLines={2}>
                    {sw.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <StateBanner
            type="info"
            message="Screen colour and real hair-dye outcomes can differ based on base tone and lighting."
          />
        </View>
      )}

      {/* Clean Credits + Watch 3 Videos to Earn 1 Free Credit */}
      <View style={{ marginTop: spacing.md, gap: 10 }}>
        {user && (
          <Card style={styles.rewardCard}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.styleName}>Credits: {creditsBalance}</Text>
              <Text style={styles.muted}>
                Watch 1 short video to earn +1 credit for previews.
              </Text>
            </View>
            <PrimaryButton
              title="Watch Ad (+1 Credit)"
              variant="secondary"
              loading={adLoading}
              disabled={adLoading}
              onPress={handleWatchAdForCredit}
            />
          </Card>
        )}
        {rewardMessage && <StateBanner type="info" message={rewardMessage} />}
        <PrimaryButton
          title={`Generate ${mode === 'hair_colour' ? 'Colour' : mode === 'beard' ? 'Beard' : 'Hairstyle'} Preview (1 Credit)`}
          onPress={() => submitTryOn.mutate()}
          loading={
            submitTryOn.isPending ||
            (!!activeJobId &&
              currentJob?.status !== 'succeeded' &&
              currentJob?.status !== 'failed' &&
              currentJob?.status !== 'cancelled')
          }
          disabled={!user || !activeSourceAssetId || (mode === 'hairstyle' && !selectedStyleId)}
        />
        {!activeSourceAssetId && (
          <Text style={styles.muted}>Tap "Add Photo" above or scan your face in Analyse first.</Text>
        )}
        {submitTryOn.isError && (
          <StateBanner
            type="error"
            message={submitTryOn.error instanceof Error ? submitTryOn.error.message : 'Unable to start preview'}
          />
        )}
        {currentJob?.status === 'failed' && (
          <StateBanner
            type="error"
            message={currentJob.errorMessage ?? 'Preview failed; your credit was refunded.'}
          />
        )}
      </View>

      {/* Previous Succeeded Result with Draggable Before/After Split Slider */}
      {currentJob && currentJob.status === 'succeeded' && currentJob.resultImageUrl && (
        <Card style={{ marginTop: spacing.md, gap: 10 }}>
          <View style={styles.headerRow}>
            <PillBadge label={currentJob.aiLabel} tone="gold" />
            <PillBadge label="Ready" tone="success" />
          </View>
          <BeforeAfterSlider
            beforeUri={resolveMediaUrl(currentJob.sourceImageUrl ?? currentJob.resultImageUrl) ?? ''}
            afterUri={resolveMediaUrl(currentJob.resultImageUrl) ?? ''}
            onGestureActiveChange={setSliderDragging}
          />
          {saveMessage && <StateBanner type="success" message={saveMessage} />}
          <View style={styles.btnRow}>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                title="Save Look"
                onPress={() => saveLookMutation.mutate()}
                loading={saveLookMutation.isPending}
              />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                title="Share"
                variant="secondary"
                onPress={() => handleShareLook(currentJob.resultImageUrl)}
              />
            </View>
          </View>
          <PrimaryButton
            title="Delete Result"
            variant="danger"
            onPress={() => deleteJobMutation.mutate(currentJob.id)}
          />
        </Card>
      )}

      {(historyQuery.data?.items?.length ?? 0) > 0 && (
        <View style={{ marginTop: spacing.lg, gap: 8 }}>
          <Text style={styles.sectionTitle}>Recent Results</Text>
          {historyQuery.data!.items.slice(0, 4).map((j) => (
            <Pressable key={j.id} onPress={() => setActiveJobId(j.id)}>
              <Card style={styles.headerRow}>
                <View>
                  <Text style={styles.styleName}>{j.type.replace('_', ' ').toUpperCase()}</Text>
                  <Text style={styles.muted}>{j.processingMs ? `${j.processingMs}ms` : j.status}</Text>
                </View>
                <PillBadge label={j.status} tone={j.status === 'succeeded' ? 'success' : 'neutral'} />
              </Card>
            </Pressable>
          ))}
        </View>
      )}

      <BottomSheetModal
        visible={photoSheetOpen}
        onClose={() => setPhotoSheetOpen(false)}
        title="Choose Portrait Source"
      >
        <View style={{ gap: 12 }}>
          <StateBanner
            type="info"
            message="Your photo is uploaded privately only after you agree to face analysis. Virtual try-on is coming soon, so photos are not sent to any external AI service right now."
          />
          <PrimaryButton title="Take a Selfie with Camera" onPress={() => handlePickPhoto('camera')} />
          <PrimaryButton
            title="Select from Photo Library"
            variant="secondary"
            onPress={() => handlePickPhoto('library')}
          />
        </View>
      </BottomSheetModal>

      <CopyStyleSheet
        visible={copySheetOpen}
        onClose={() => setCopySheetOpen(false)}
        userPhotoUri={activeSourcePreviewUri}
        userAssetId={activeSourceAssetId}
        useAiProvider={false}
        onPickUserPhoto={() => {
          setCopySheetOpen(false);
          setPhotoSheetOpen(true);
        }}
        onJobCompleted={(job) => {
          setActiveJobId(job.id);
          void qc.invalidateQueries({ queryKey: ['tryon-history'] });
          void qc.invalidateQueries({ queryKey: ['subscription-me'] });
        }}
      />

      <FaceConsentModal
        visible={pendingPickSource !== null}
        onCancel={() => setPendingPickSource(null)}
        onAgree={handleConsentAgreeAndPick}
      />
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 112 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  iconToggleRow: { flexDirection: 'row', gap: 8 },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconCircleActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  iconText: { fontSize: 16, color: colors.text },
  portraitBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: spacing.md,
    borderColor: colors.borderAccent,
  },
  miniAvatar: { width: 46, height: 46, borderRadius: 23 },
  pillRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  filterPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterPillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterPillText: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  filterPillTextActive: { color: '#fff' },
  moustacheToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  moustacheToggleActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryMuted,
  },
  moustacheToggleText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  rewardCard: {
    gap: 10,
    borderColor: colors.borderAccent,
  },
  grid2: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  gridCell: { width: '48.3%' },
  uploadRefCard: {
    height: 185,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  plusBig: { color: colors.textMuted, fontSize: 32, fontWeight: '300' },
  uploadRefLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  studioCard: {
    height: 185,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
  },
  studioCardActive: { borderColor: colors.primary, borderWidth: 2 },
  studioCardImg: { width: '100%', height: '100%' },
  studioCardLabel: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 8,
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: 'rgba(10,8,18,0.72)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    overflow: 'hidden',
    textAlign: 'center',
  },
  scoreBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(124, 58, 237, 0.92)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  scoreBadgeText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' },
  beardCard: {
    minHeight: 145,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 6,
    justifyContent: 'space-between',
  },
  beardIconRing: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(139, 92, 246, 0.14)',
    borderWidth: 1,
    borderColor: colors.borderAccent,
    justifyContent: 'center',
    alignItems: 'center',
  },
  colorGrid3: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  colorCell: {
    width: '31%',
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    paddingBottom: 6,
    gap: 5,
  },
  colorCellActive: { borderColor: colors.primary, borderWidth: 2 },
  colorSwatchBox: { width: '100%', height: 78, overflow: 'hidden', position: 'relative' },
  sheenHighlight: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '42%',
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  colorLabel: { color: colors.text, fontSize: 11, fontWeight: '700', textAlign: 'center', paddingHorizontal: 4 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: colors.text },
  styleName: { color: colors.text, fontWeight: '700', fontSize: 14 },
  muted: { color: colors.textMuted, fontSize: 12 },
  btnRow: { flexDirection: 'row', gap: 10 },
  });
