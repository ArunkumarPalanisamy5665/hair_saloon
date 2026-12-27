import React, { useState } from 'react';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { UserProfile } from '@styleai/shared-types';
import { Card, FieldInput, PrimaryButton, StateBanner } from '../../src/components/ui';
import { apiClient } from '../../src/services/api';
import { useAuthStore } from '../../src/state/auth-store';
import { colors, spacing } from '../../src/theme/tokens';

export default function LoginScreen() {
  const setSession = useAuthStore((s) => s.setSession);
  const enterGuestMode = useAuthStore((s) => s.enterGuestMode);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        user: UserProfile;
      }>('/auth/login', { email: email.trim(), password });
      await setSession(res.accessToken, res.refreshToken, res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.brand}>StyleAI</Text>
        <Text style={styles.subtitle}>
          Personal hairstyle, colour, and grooming guidance built around your proportions and privacy.
        </Text>

        <Card style={{ marginTop: spacing.lg }}>
          <Text style={styles.title}>Sign In</Text>
          {error && <StateBanner type="error" message={error} />}

          <FieldInput
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
          />
          <FieldInput
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            secureTextEntry
          />
          <PrimaryButton title="Sign In" onPress={handleLogin} loading={loading} />

          <View style={styles.footerRow}>
            <Link href="/(auth)/register" asChild>
              <Pressable>
                <Text style={styles.link}>Create account</Text>
              </Pressable>
            </Link>
            <Pressable onPress={enterGuestMode}>
              <Text style={styles.linkMuted}>Browse as Guest</Text>
            </Pressable>
          </View>
        </Card>

        <StateBanner
          type="info"
          message="Your photos are private by default and never used for AI model training without separate explicit consent."
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, justifyContent: 'center', flexGrow: 1 },
  brand: { fontSize: 34, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 14, color: colors.textMuted, marginTop: 6, lineHeight: 20 },
  title: { fontSize: 20, fontWeight: '700', color: colors.text, marginBottom: spacing.md },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  link: { color: colors.primary, fontWeight: '600', fontSize: 14 },
  linkMuted: { color: colors.textMuted, fontWeight: '500', fontSize: 14 },
});
