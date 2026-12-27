import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useThemeColors } from '../state/theme-store';
import { radius } from '../theme/tokens';

const DEFAULT_TEST_BANNER_ID =
  Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS ?? 'ca-app-pub-3940256099942544/2934735716'
    : process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID ?? 'ca-app-pub-3940256099942544/6300978111';

type AdsBannerModule = {
  BannerAd: React.ComponentType<{
    unitId: string;
    size: string;
    requestOptions?: Record<string, unknown>;
    onAdFailedToLoad?: () => void;
  }>;
  BannerAdSize: { ANCHORED_ADAPTIVE_BANNER: string; BANNER: string };
  TestIds: { BANNER: string };
};

function loadBannerModule(): AdsBannerModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-google-mobile-ads') as AdsBannerModule;
  } catch {
    return null;
  }
}

export function HomeBannerAd() {
  const c = useThemeColors();
  const [failed, setFailed] = useState(false);
  const mod = loadBannerModule();

  if (!mod || failed) return null;

  const { BannerAd, BannerAdSize, TestIds } = mod;
  const unitId = __DEV__ ? TestIds.BANNER : DEFAULT_TEST_BANNER_ID;

  return (
    <View style={[styles.wrap, { backgroundColor: c.surface, borderColor: c.border }]}>
      <BannerAd
        unitId={unitId}
        size={BannerAdSize.BANNER}
        requestOptions={{ requestNonPersonalizedAdsOnly: true }}
        onAdFailedToLoad={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 14,
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
