import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Slot, useRouter, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '../src/state/auth-store';
import { colors } from '../src/theme/tokens';

const queryClient = new QueryClient();

function RootNavigator() {
  const { hydrated, user, isGuest, hydrate } = useAuthStore();
  const segments = useSegments();
  const router = useRouter();
  const [fontsLoaded] = useFonts(Ionicons.font);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated) return;
    const inAuthGroup = segments[0] === '(auth)';
    if (!user && !isGuest && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (user && !user.onboardingCompleted && (segments as string[])[1] !== 'onboarding') {
      router.replace('/(auth)/onboarding');
    } else if ((user?.onboardingCompleted || isGuest) && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [hydrated, user, isGuest, segments, router]);

  if (!hydrated) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return <Slot />;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="light" />
        <RootNavigator />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
