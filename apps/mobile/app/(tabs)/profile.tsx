import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { colors, spacing } from '../../src/theme/tokens';

export default function ProfileScreen() {
  const qc = useQueryClient();
  const { user, signOut, activeFaceShape } = useAuthStore();

  const [routineTitle, setRoutineTitle] = useState('');
  const [cutNotes, setCutNotes] = useState('');
  const [chatMsg, setChatMsg] = useState('');
  const [chatReply, setChatReply] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [exportJson, setExportJson] = useState<string | null>(null);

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

  const routinesQuery = useQuery({
    queryKey: ['routines'],
    queryFn: () =>
      apiClient.get<{ items: Array<{ id: string; title: string; frequencyDays: number }> }>(
        '/routines'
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

  const addRoutine = useMutation({
    mutationFn: () =>
      apiClient.post('/routines', {
        title: routineTitle.trim(),
        category: 'wash',
        frequencyDays: 3,
        steps: ['Gentle shampoo', 'Conditioner 2 min'],
      }),
    onSuccess: () => {
      setRoutineTitle('');
      setFeedbackBanner('Grooming routine added!');
      qc.invalidateQueries({ queryKey: ['routines'] });
    },
  });

  const addCutLog = useMutation({
    mutationFn: () =>
      apiClient.post('/haircut-logs', {
        cutDate: new Date().toISOString().slice(0, 10),
        notes: cutNotes.trim() || 'Routine trim',
      }),
    onSuccess: () => {
      setCutNotes('');
      setFeedbackBanner('Haircut logged to your calendar!');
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

  const upgradeMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/subscriptions/checkout', {
        plan: 'premium_monthly',
        platform: 'android',
      }),
    onSuccess: () => {
      setFeedbackBanner('Premium Monthly activated! 100 AI credits added to your account.');
      qc.invalidateQueries({ queryKey: ['subscription-me'] });
    },
  });

  const exportData = async () => {
    const data = await apiClient.get<Record<string, unknown>>('/users/me/export');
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
      <View style={[styles.container, { padding: spacing.lg, justifyContent: 'center', gap: 16 }]}>
        <StateBanner
          type="info"
          message="Sign in to access saved looks, grooming routines, haircut calendar, and privacy controls."
        />
        <PrimaryButton title="Go to Sign In" onPress={signOut} />
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.profileHeader}>
        <View style={{ flex: 1 }}>
          <PillBadge label={subQuery.data?.subscription?.plan ?? 'free'} tone="gold" />
          <Text style={styles.title}>{user.displayName}</Text>
          <Text style={styles.muted}>{user.email}</Text>
        </View>
        <Card style={{ alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14 }}>
          <Text style={styles.creditsNum}>
            {subQuery.data?.subscription?.creditsBalance ?? '—'}
          </Text>
          <Text style={styles.muted}>Credits</Text>
        </Card>
      </View>

      {feedbackBanner && <StateBanner type="success" message={feedbackBanner} />}

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>Saved Looks ({savedQuery.data?.items.length ?? 0})</Text>
        {(savedQuery.data?.items ?? []).length === 0 ? (
          <Text style={styles.itemText}>No saved looks yet — save a preview from Try-On.</Text>
        ) : (
          (savedQuery.data?.items ?? []).map((l) => (
            <Text key={l.id} style={styles.itemText}>
              • {l.title} ({l.collectionName})
            </Text>
          ))
        )}
      </Card>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>Grooming Routines ({routinesQuery.data?.items.length ?? 0})</Text>
        {(routinesQuery.data?.items ?? []).map((r) => (
          <Text key={r.id} style={styles.itemText}>
            • {r.title} (every {r.frequencyDays} days)
          </Text>
        ))}
        <FieldInput
          label="New Routine"
          value={routineTitle}
          onChangeText={setRoutineTitle}
          placeholder="Curl hydration wash"
        />
        <PrimaryButton
          title="Add Routine"
          onPress={() => addRoutine.mutate()}
          loading={addRoutine.isPending}
          disabled={!routineTitle.trim()}
        />
      </Card>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>Haircut Calendar ({logsQuery.data?.items.length ?? 0})</Text>
        {(logsQuery.data?.items ?? []).slice(0, 5).map((l) => (
          <Text key={l.id} style={styles.itemText}>
            • {l.cutDate}: {l.notes}
          </Text>
        ))}
        <FieldInput
          label="Log Haircut Notes"
          value={cutNotes}
          onChangeText={setCutNotes}
          placeholder="Mid taper trim"
        />
        <PrimaryButton
          title="Log Today's Haircut"
          onPress={() => addCutLog.mutate()}
          loading={addCutLog.isPending}
        />
      </Card>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>AI Grooming Assistant</Text>
        <FieldInput
          label="Ask a style or grooming question"
          value={chatMsg}
          onChangeText={setChatMsg}
          placeholder="How should I style wavy hair?"
        />
        <PrimaryButton
          title="Ask Assistant"
          onPress={() => askStylist.mutate()}
          loading={askStylist.isPending}
          disabled={chatMsg.trim().length < 2}
        />
        {chatReply && <StateBanner type="info" message={chatReply} />}
      </Card>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>Subscription & Privacy Controls</Text>
        <View style={{ gap: 10 }}>
          <PrimaryButton
            title="Upgrade to Premium (100 Credits/mo)"
            onPress={() => upgradeMutation.mutate()}
            loading={upgradeMutation.isPending}
          />
          <PrimaryButton title="Export My Data (JSON)" variant="outline" onPress={exportData} />
          <PrimaryButton title="Sign Out" variant="secondary" onPress={signOut} />
          <PrimaryButton title="Delete Account & All Photos" variant="danger" onPress={deleteAccount} />
        </View>
      </Card>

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

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, paddingBottom: 40 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: spacing.md },
  title: { fontSize: 24, fontWeight: '800', color: colors.text, marginTop: 6 },
  creditsNum: { fontSize: 20, fontWeight: '800', color: colors.primaryLight },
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
