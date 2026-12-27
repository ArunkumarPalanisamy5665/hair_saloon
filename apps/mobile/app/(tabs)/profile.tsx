import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { FaceAnalysisResponse } from '@styleai/shared-types';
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
import { useThemeColors, useThemeStore } from '../../src/state/theme-store';
import { spacing, ThemeColors } from '../../src/theme/tokens';

export default function ProfileScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const c = useThemeColors();
  const styles = useMemo(() => createStyles(c), [c]);
  const themeMode = useThemeStore((s) => s.mode);
  const toggleThemeMode = useThemeStore((s) => s.toggleMode);
  const { user, signOut, activeFaceShape } = useAuthStore();

  const [cutNotes, setCutNotes] = useState('');
  const [chatMsg, setChatMsg] = useState('');
  const [chatReply, setChatReply] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const subQuery = useQuery({
    queryKey: ['subscription-me'],
    queryFn: () =>
      apiClient.get<{ subscription: { plan: string; creditsBalance: number } | null }>(
        '/subscriptions/me'
      ),
    enabled: !!user,
  });

  const savedQuery = useQuery({
    queryKey: ['saved-looks'],
    queryFn: () =>
      apiClient.get<{ items: Array<{ id: string; title: string; collectionName: string }> }>(
        '/saved-looks'
      ),
    enabled: !!user,
  });

  const logsQuery = useQuery({
    queryKey: ['haircut-logs'],
    queryFn: () =>
      apiClient.get<{ items: Array<{ id: string; cutDate: string; notes: string }> }>(
        '/haircut-logs'
      ),
    enabled: !!user,
  });

  const scanHistoryQuery = useQuery({
    queryKey: ['face-analyses-history'],
    queryFn: () => apiClient.get<{ items: FaceAnalysisResponse[] }>('/face-analyses'),
    enabled: !!user,
  });

  const addCutLog = useMutation({
    mutationFn: () =>
      apiClient.post('/haircut-logs', {
        cutDate: new Date().toISOString().slice(0, 10),
        notes: cutNotes.trim() || 'Routine trim',
      }),
    onSuccess: () => {
      setCutNotes('');
      setFeedbackBanner('Haircut logged to your history!');
      qc.invalidateQueries({ queryKey: ['haircut-logs'] });
    },
  });

  const askStylist = useMutation({
    mutationFn: () =>
      apiClient.post<{ reply: string; disclaimer: string }>('/stylist-chat', {
        message: chatMsg.trim(),
        faceShape: activeFaceShape ?? undefined,
      }),
    onSuccess: (res) => {
      setChatReply(`${res.reply}\n\n${res.disclaimer}`);
      setChatMsg('');
    },
  });

  const deleteSavedMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      await Promise.all(ids.map((id) => apiClient.delete(`/saved-looks/${id}`)));
    },
    onSuccess: () => {
      setSelectedIds([]);
      setSelectMode(false);
      setFeedbackBanner('Selected looks removed.');
      void qc.invalidateQueries({ queryKey: ['saved-looks'] });
    },
  });

  const exportData = async () => {
    const data = await apiClient.get<Record<string, unknown>>('/users/me/export');
    setSettingsOpen(false);
    setExportJson(JSON.stringify(data, null, 2));
  };

  const deleteAccount = async () => {
    Alert.alert('Delete Account', 'This permanently deletes your profile, photos, and generated results.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await apiClient.delete('/users/me');
          await signOut();
        },
      },
    ]);
  };

  if (!user) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: c.bg, padding: spacing.lg, justifyContent: 'center', gap: 16 },
        ]}
      >
        <StateBanner
          type="info"
          message="Sign in to view your saved looks, haircut log, and privacy controls."
        />
        <PrimaryButton title="Go to Sign In" onPress={signOut} />
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: c.bg }]}
      contentContainerStyle={[styles.content, { paddingBottom: 112 }]}
    >
      <View style={styles.profileHeader}>
        <View style={{ flex: 1 }}>
          <PillBadge label={subQuery.data?.subscription?.plan ?? 'free'} tone="gold" />
          <Text style={[styles.title, { color: c.text }]}>{user.displayName}</Text>
          <Text style={[styles.muted, { color: c.textMuted }]}>
            {activeFaceShape ? `Face shape: ${activeFaceShape.toUpperCase()}` : user.email}
          </Text>
        </View>
        <Card style={styles.creditsBox}>
          <Text style={[styles.creditsNum, { color: c.primaryLight }]}>
            {subQuery.data?.subscription?.creditsBalance ?? '—'}
          </Text>
          <Text style={[styles.muted, { color: c.textMuted }]}>Credits</Text>
        </Card>
        <Pressable
          style={[styles.settingsBtn, { backgroundColor: c.surface, borderColor: c.border }]}
          onPress={() => setSettingsOpen(true)}
        >
          <Ionicons name="settings-outline" size={20} color={c.text} />
        </Pressable>
      </View>

      {feedbackBanner && <StateBanner type="success" message={feedbackBanner} />}

      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons
              name={themeMode === 'dark' ? 'moon' : 'sunny'}
              size={20}
              color={themeMode === 'dark' ? c.primaryLight : c.gold}
            />
            <View>
              <Text style={styles.sectionTitle}>Appearance</Text>
              <Text style={styles.muted}>
                {themeMode === 'dark' ? 'Dark Mode active' : 'Light Mode active'}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={() => void toggleThemeMode()}
            style={styles.selectBtn}
          >
            <Text style={styles.selectBtnText}>
              {themeMode === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
            </Text>
          </Pressable>
        </View>
      </Card>

      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Saved Looks ({savedQuery.data?.items.length ?? 0})</Text>
          {(savedQuery.data?.items.length ?? 0) > 0 && (
            <Pressable
              onPress={() => {
                setSelectMode((v) => !v);
                setSelectedIds([]);
              }}
              style={styles.selectBtn}
            >
              <Text style={styles.selectBtnText}>{selectMode ? 'Cancel' : 'Select'}</Text>
            </Pressable>
          )}
        </View>
        {(savedQuery.data?.items ?? []).length === 0 ? (
          <Text style={styles.itemText}>
            No saved looks yet — save a preview from Try-On to keep it ready for your barber.
          </Text>
        ) : (
          <View style={styles.savedGrid}>
            {(savedQuery.data?.items ?? []).map((l) => {
              const checked = selectedIds.includes(l.id);
              return (
                <Pressable
                  key={l.id}
                  style={[styles.savedTile, checked && styles.savedTileChecked]}
                  onPress={() => {
                    if (!selectMode) return;
                    setSelectedIds((prev) =>
                      prev.includes(l.id) ? prev.filter((x) => x !== l.id) : [...prev, l.id]
                    );
                  }}
                >
                  <Text style={styles.savedTitle} numberOfLines={2}>
                    {selectMode ? (checked ? '☑ ' : '☐ ') : ''}
                    {l.title}
                  </Text>
                  <Text style={styles.savedMeta}>{l.collectionName}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        {selectMode && selectedIds.length > 0 && (
          <View style={{ marginTop: 8 }}>
            <PrimaryButton
              title={`Delete Selected (${selectedIds.length})`}
              variant="danger"
              loading={deleteSavedMutation.isPending}
              onPress={() => deleteSavedMutation.mutate(selectedIds)}
            />
          </View>
        )}
      </Card>

      <Card style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.sectionTitle}>Face Scan History</Text>
            <Text style={styles.muted}>
              {scanHistoryQuery.data?.items.length ?? 0} saved scans
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/scan-history')}
            style={styles.selectBtn}
          >
            <Text style={styles.selectBtnText}>View History</Text>
          </Pressable>
        </View>
      </Card>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>Haircut History ({logsQuery.data?.items.length ?? 0})</Text>
        {(logsQuery.data?.items ?? []).slice(0, 5).map((l) => (
          <Text key={l.id} style={styles.itemText}>
            • {l.cutDate}: {l.notes}
          </Text>
        ))}
        <FieldInput
          label="Log a trim or haircut"
          value={cutNotes}
          onChangeText={setCutNotes}
          placeholder="Mid taper trim, #2 on sides"
        />
        <PrimaryButton
          title="Log Today's Haircut"
          onPress={() => addCutLog.mutate()}
          loading={addCutLog.isPending}
        />
      </Card>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>AI Stylist Q&A</Text>
        <FieldInput
          label="Ask a style or grooming question"
          value={chatMsg}
          onChangeText={setChatMsg}
          placeholder="How should I style wavy hair?"
        />
        <PrimaryButton
          title="Ask Stylist"
          onPress={() => askStylist.mutate()}
          loading={askStylist.isPending}
          disabled={chatMsg.trim().length < 2}
        />
        {chatReply && <StateBanner type="info" message={chatReply} />}
      </Card>

      <BottomSheetModal
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Account & Privacy"
      >
        <View style={{ gap: 10 }}>
          <Text style={[styles.muted, { color: c.textMuted }]}>{user.email}</Text>
          <PrimaryButton
            title={themeMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            variant="secondary"
            onPress={() => void toggleThemeMode()}
          />
          <PrimaryButton title="Export My Data (JSON)" variant="outline" onPress={exportData} />
          <PrimaryButton title="Sign Out" variant="secondary" onPress={signOut} />
          <PrimaryButton title="Delete Account & All Photos" variant="danger" onPress={deleteAccount} />
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={!!exportJson}
        onClose={() => setExportJson(null)}
        title="Your Exported Account Data"
      >
        <Text style={styles.codeBlock}>{exportJson}</Text>
      </BottomSheetModal>
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 112 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: spacing.md },
  title: { fontSize: 24, fontWeight: '800', color: colors.text, marginTop: 6 },
  creditsBox: { alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14 },
  creditsNum: { fontSize: 20, fontWeight: '800', color: colors.primaryLight },
  settingsBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  selectBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.surfaceElevated },
  selectBtnText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  savedGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 6 },
  savedTile: {
    width: '48%',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 4,
  },
  savedTileChecked: { borderWidth: 2, borderColor: colors.primary },
  scanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  metricsBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 4,
  },
  metricLine: { color: colors.text, fontSize: 13, fontWeight: '600' },
  savedTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  savedMeta: { color: colors.textMuted, fontSize: 11 },
  muted: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  card: { marginBottom: spacing.md, gap: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  itemText: { color: colors.textSecondary, fontSize: 13 },
  codeBlock: {
    color: colors.textSecondary,
    fontFamily: 'monospace',
    fontSize: 11,
    lineHeight: 16,
  },
  });
