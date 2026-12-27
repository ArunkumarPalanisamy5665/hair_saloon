import React, { useState } from 'react';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { UserProfile } from '@styleai/shared-types';
import { Card, FieldInput, PrimaryButton, StateBanner } from '../../src/components/ui';
import { apiClient } from '../../src/services/api';
import { useAuthStore } from '../../src/state/auth-store';
import { colors, spacing } from '../../src/theme/tokens';

export default function RegisterScreen() {
  const setSession = useAuthStore((s) => s.setSession);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegister = async () => {
    setError(null);
    if (!ageConfirmed || !privacyAccepted) {
      setError('Please confirm you are 18+ and accept the privacy policy.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        user: UserProfile;
      }>('/auth/register', {
        displayName: displayName.trim(),
        email: email.trim(),
        password,
        ageConfirmed: true,
        privacyAccepted: true,
      });
      await setSession(res.accessToken, res.refreshToken, res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.heading}>Create Your StyleAI Account</Text>
        <Card style={{ marginTop: spacing.md }}>
          {error && <StateBanner type="error" message={error} />}
          <FieldInput label="Display Name" value={displayName} onChangeText={setDisplayName} placeholder="Alex" autoCapitalize="words" />
          <FieldInput label="Email" value={email} onChangeText={setEmail} placeholder="alex@example.com" />
          <FieldInput label="Password (8+ chars, 1 uppercase, 1 number)" value={password} onChangeText={setPassword} placeholder="••••••••" secureTextEntry />

          <View style={styles.switchRow}>
            <Switch value={ageConfirmed} onValueChange={setAgeConfirmed} trackColor={{ true: colors.primary }} />
            <Text style={styles.switchText}>I confirm I am 18 years or older.</Text>
          </View>

          <View style={styles.switchRow}>
            <Switch value={privacyAccepted} onValueChange={setPrivacyAccepted} trackColor={{ true: colors.primary }} />
            <Text style={styles.switchText}>
              I accept the Privacy Policy. To generate hairstyle previews, your photo is sent securely to a third-party AI provider (fal.ai) with short retention and is not used for model training. You can delete your photos anytime.
            </Text>
          </View>

          <PrimaryButton title="Create Account" onPress={handleRegister} loading={loading} />

          <Link href="/(auth)/login" asChild>
            <Pressable style={{ marginTop: spacing.md, alignItems: 'center' }}>
              <Text style={styles.link}>Already have an account? Sign In</Text>
            </Pressable>
          </Link>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, flexGrow: 1, justifyContent: 'center' },
  heading: { fontSize: 26, fontWeight: '800', color: colors.text },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: spacing.md },
  switchText: { color: colors.textMuted, fontSize: 13, flex: 1, lineHeight: 18 },
  link: { color: colors.primary, fontWeight: '600', fontSize: 14 },
});
