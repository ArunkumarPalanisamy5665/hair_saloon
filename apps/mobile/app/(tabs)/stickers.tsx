import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Card, PillBadge, PrimaryButton, StateBanner } from '../../src/components/ui';
import { apiClient } from '../../src/services/api';
import { showRewardedAdGate } from '../../src/services/rewarded-ad';
import { useAuthStore } from '../../src/state/auth-store';
import { colors, radius, spacing } from '../../src/theme/tokens';

type BorderThickness = 'none' | 'thin' | 'thick';
type OutputFormat = 'png' | 'webp';

const BORDER_COLORS = [
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Purple', hex: '#8B5CF6' },
  { name: 'Gold', hex: '#F5C451' },
  { name: 'Cyan', hex: '#22D3EE' },
  { name: 'Pink', hex: '#F472B6' },
  { name: 'Black', hex: '#141418' },
];

export default function StickersScreen() {
  const { user, activeSourceAssetId, activeSourcePreviewUri } = useAuthStore();

  const [sourceUri, setSourceUri] = useState<string | null>(null);
  const [sourceBase64, setSourceBase64] = useState<string | null>(null);
  const [useActivePortrait, setUseActivePortrait] = useState(false);

  const [borderThickness, setBorderThickness] = useState<BorderThickness>('thick');
  const [borderColorHex, setBorderColorHex] = useState<string>('#FFFFFF');
  const [caption, setCaption] = useState<string>('');
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('png');

  const [loading, setLoading] = useState(false);
  const [adBusy, setAdBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [stickerBase64, setStickerBase64] = useState<string | null>(null);
  const [stickerMime, setStickerMime] = useState<string>('image/png');
  const [stickerDims, setStickerDims] = useState<{ w: number; h: number } | null>(null);

  const pickPhoto = async (fromCamera: boolean) => {
    setError(null);
    setStatus(null);
    setUseActivePortrait(false);

    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError(`Permission is required to access your ${fromCamera ? 'camera' : 'photo library'}.`);
      return;
    }

    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.75,
          base64: true,
        })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.75,
          base64: true,
        });

    if (!res.canceled && res.assets?.[0]) {
      setSourceUri(res.assets[0].uri);
      setSourceBase64(res.assets[0].base64 ?? null);
      setStickerBase64(null);
    }
  };

  const handleUseCurrentPortrait = () => {
    if (!activeSourceAssetId || !activeSourcePreviewUri) {
      setError('No active portrait yet — pick a photo or scan your face in Analyse.');
      return;
    }
    setError(null);
    setStatus(null);
    setUseActivePortrait(true);
    setSourceUri(activeSourcePreviewUri);
    setSourceBase64(null);
    setStickerBase64(null);
  };

  const handleGenerateSticker = async () => {
    if (!user) {
      setError('Please sign in to create stickers.');
      return;
    }
    if (!sourceBase64 && !(useActivePortrait && activeSourceAssetId)) {
      setError('Choose a photo first.');
      return;
    }

    setError(null);
    setStatus(null);
    setLoading(true);
    try {
      const res = await apiClient.post<{
        stickerImageBase64: string;
        mimeType: string;
        width: number;
        height: number;
        processingMs: number;
      }>('/stickers', {
        imageBase64: useActivePortrait ? undefined : sourceBase64,
        sourceAssetId: useActivePortrait ? activeSourceAssetId : undefined,
        borderThickness,
        borderColorHex,
        caption: caption.trim() || undefined,
        outputFormat,
      });

      setStickerBase64(res.stickerImageBase64);
      setStickerMime(res.mimeType);
      setStickerDims({ w: res.width, h: res.height });
      setStatus(`Sticker ready in ${res.processingMs}ms (zero API cost)!`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create sticker');
    } finally {
      setLoading(false);
    }
  };

  const writeTempStickerFile = async (): Promise<string> => {
    if (!stickerBase64) throw new Error('Generate a sticker first');
    const ext = stickerMime === 'image/webp' ? 'webp' : 'png';
    const filePath = `${FileSystem.cacheDirectory}styleai-sticker-${Date.now()}.${ext}`;
    await FileSystem.writeAsStringAsync(filePath, stickerBase64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return filePath;
  };

  const handleCopyToClipboard = async () => {
    if (!stickerBase64) return;
    setError(null);
    setAdBusy(true);
    try {
      await showRewardedAdGate();
      await Clipboard.setImageAsync(stickerBase64);
      setStatus('Sticker copied to clipboard! Paste it directly in WhatsApp or chats.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not copy sticker image to clipboard');
    } finally {
      setAdBusy(false);
    }
  };

  const handleShareSticker = async () => {
    if (!stickerBase64) return;
    setError(null);
    setAdBusy(true);
    try {
      await showRewardedAdGate();
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        setError('Image sharing is not supported on this device.');
        return;
      }
      const filePath = await writeTempStickerFile();
      await Sharing.shareAsync(filePath, {
        mimeType: stickerMime,
        dialogTitle: 'Share Sticker',
        UTI: stickerMime === 'image/webp' ? 'org.webmproject.webp' : 'public.png',
      });
      setStatus('Sticker shared!');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not share sticker image');
    } finally {
      setAdBusy(false);
    }
  };

  const previewDataUri = stickerBase64 ? `data:${stickerMime};base64,${stickerBase64}` : null;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <PillBadge label="Zero API Cost • Free" tone="success" />
        <PillBadge label="PNG / WebP" tone="primary" />
      </View>
      <Text style={styles.title}>Sticker Maker</Text>
      <Text style={styles.sub}>
        Removes background automatically, adds a crisp outline & caption, and lets you copy or share the real sticker image.
      </Text>

      {/* Photo Picker */}
      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>1. Choose Photo</Text>
        <View style={styles.btnRow}>
          <View style={{ flex: 1 }}>
            <PrimaryButton title="Camera" variant="secondary" onPress={() => pickPhoto(true)} />
          </View>
          <View style={{ flex: 1 }}>
            <PrimaryButton title="Gallery" variant="outline" onPress={() => pickPhoto(false)} />
          </View>
        </View>
        {activeSourceAssetId && (
          <PrimaryButton
            title="Use Current Portrait"
            variant="secondary"
            onPress={handleUseCurrentPortrait}
          />
        )}
        {sourceUri && !previewDataUri && (
          <View style={styles.sourcePreviewWrap}>
            <Image source={{ uri: sourceUri }} style={styles.sourcePreview} contentFit="contain" />
          </View>
        )}
      </Card>

      {/* Sticker Customization */}
      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>2. Customize Sticker</Text>

        <Text style={styles.label}>Outline Thickness</Text>
        <View style={styles.chipRow}>
          {(['none', 'thin', 'thick'] as BorderThickness[]).map((t) => (
            <Pressable
              key={t}
              onPress={() => setBorderThickness(t)}
              style={[styles.chip, borderThickness === t && styles.chipActive]}
            >
              <Text style={[styles.chipText, borderThickness === t && styles.chipTextActive]}>
                {t}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Outline Color</Text>
        <View style={styles.colorRow}>
          {BORDER_COLORS.map((c) => {
            const active = borderColorHex === c.hex;
            return (
              <Pressable
                key={c.hex}
                onPress={() => setBorderColorHex(c.hex)}
                style={[styles.colorDotWrap, active && styles.colorDotWrapActive]}
              >
                <View style={[styles.colorDot, { backgroundColor: c.hex }]} />
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.label}>Caption Text (Optional)</Text>
        <TextInput
          value={caption}
          onChangeText={setCaption}
          maxLength={60}
          placeholder="e.g. Bro!! / Good Vibes"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />

        <Text style={styles.label}>Output Format</Text>
        <View style={styles.chipRow}>
          {(['png', 'webp'] as OutputFormat[]).map((fmt) => (
            <Pressable
              key={fmt}
              onPress={() => setOutputFormat(fmt)}
              style={[styles.chip, outputFormat === fmt && styles.chipActive]}
            >
              <Text style={[styles.chipText, outputFormat === fmt && styles.chipTextActive]}>
                {fmt.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </View>

        <PrimaryButton
          title="Convert to Sticker"
          onPress={handleGenerateSticker}
          loading={loading}
          disabled={!sourceBase64 && !(useActivePortrait && activeSourceAssetId)}
        />
      </Card>

      {error && <StateBanner type="error" message={error} />}
      {status && <StateBanner type="success" message={status} />}

      {/* Sticker Result Preview + Ad-Gated Actions */}
      {previewDataUri && (
        <Card style={styles.card}>
          <View style={styles.headerRow}>
            <Text style={styles.sectionTitle}>Your Sticker</Text>
            {stickerDims && (
              <PillBadge label={`${stickerDims.w}×${stickerDims.h} ${outputFormat.toUpperCase()}`} tone="gold" />
            )}
          </View>

          <View style={styles.checkerStage}>
            <Image source={{ uri: previewDataUri }} style={styles.stickerImg} contentFit="contain" />
          </View>

          <StateBanner
            type="info"
            message="Watch a quick Google Ad to copy to clipboard or share the sticker image."
          />

          <View style={styles.btnRow}>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                title="Copy Clipboard"
                onPress={handleCopyToClipboard}
                loading={adBusy}
                disabled={adBusy}
              />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                title="Share Image"
                variant="secondary"
                onPress={handleShareSticker}
                loading={adBusy}
                disabled={adBusy}
              />
            </View>
          </View>
        </Card>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 48, gap: 12 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  sub: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  card: { gap: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  btnRow: { flexDirection: 'row', gap: 10 },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  chipTextActive: { color: '#fff' },
  colorRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  colorDotWrap: {
    padding: 3,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  colorDotWrapActive: { borderColor: colors.primaryLight },
  colorDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  input: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  sourcePreviewWrap: {
    height: 200,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: '#0A0812',
    borderWidth: 1,
    borderColor: colors.border,
  },
  sourcePreview: { width: '100%', height: '100%' },
  checkerStage: {
    height: 290,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: '#1E1B2E',
    borderWidth: 1,
    borderColor: colors.borderAccent,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 10,
  },
  stickerImg: { width: '100%', height: '100%' },
});
