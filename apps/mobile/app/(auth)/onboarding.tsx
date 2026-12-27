import React, { useState } from 'react';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { HairLength, HairTexture, MaintenanceLevel } from '@styleai/shared-types';
import { Card, PrimaryButton, StateBanner } from '../../src/components/ui';
import { apiClient } from '../../src/services/api';
import { useAuthStore } from '../../src/state/auth-store';
import { colors, radius, spacing } from '../../src/theme/tokens';

function OptionChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: T[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((opt) => (
          <Pressable
            key={opt}
            onPress={() => onChange(opt)}
            style={[styles.chip, value === opt && styles.chipActive]}
          >
            <Text style={[styles.chipText, value === opt && styles.chipTextActive]}>{opt}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const hydrate = useAuthStore((s) => s.hydrate);
  const [length, setLength] = useState<HairLength>('short');
  const [texture, setTexture] = useState<HairTexture>('wavy');
  const [maintenance, setMaintenance] = useState<MaintenanceLevel>('medium');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    setLoading(true);
    setError(null);
    try {
      await apiClient.put('/users/me/preferences', {
        preferredLength: length,
        hairTexture: texture,
        maintenanceTolerance: maintenance,
        onboardingCompleted: true,
      });
      await hydrate();
      router.replace('/(tabs)');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Personalise Your StyleAI</Text>
        <Text style={styles.subtitle}>
          Tell us your starting preferences. You can change these anytime in Profile.
        </Text>
        <Card style={{ marginTop: spacing.lg }}>
          {error && <StateBanner type="error" message={error} />}
          <OptionChips label="Preferred Hair Length" options={['short', 'medium', 'long']} value={length} onChange={setLength} />
          <OptionChips label="Hair Texture" options={['straight', 'wavy', 'curly', 'coily', 'any']} value={texture} onChange={setTexture} />
          <OptionChips label="Daily Styling Maintenance" options={['low', 'medium', 'high']} value={maintenance} onChange={setMaintenance} />
          <PrimaryButton title="Continue to StyleAI" onPress={handleSave} loading={loading} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, flexGrow: 1, justifyContent: 'center' },
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 14, color: colors.textMuted, marginTop: 6 },
  label: { color: colors.textMuted, fontSize: 13, fontWeight: '600', marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textMuted, textTransform: 'capitalize', fontWeight: '600', fontSize: 13 },
  chipTextActive: { color: '#fff' },
});
