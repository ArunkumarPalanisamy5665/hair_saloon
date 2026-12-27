import { Platform } from 'react-native';

/**
 * Official Google AdMob test Rewarded Ad unit IDs.
 * Override with EXPO_PUBLIC_ADMOB_REWARDED_ANDROID / EXPO_PUBLIC_ADMOB_REWARDED_IOS in production.
 */
const DEFAULT_TEST_REWARDED_ID =
  Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_ADMOB_REWARDED_IOS ?? 'ca-app-pub-3940256099942544/1712485313'
    : process.env.EXPO_PUBLIC_ADMOB_REWARDED_ANDROID ?? 'ca-app-pub-3940256099942544/5224354917';

let mobileAdsInitialized = false;

type MobileAdsModule = {
  default: () => { initialize: () => Promise<unknown> };
  RewardedAd: {
    createForAdRequest: (adUnitId: string, opts?: Record<string, unknown>) => {
      load: () => void;
      show: () => Promise<void>;
      addAdEventListener: (event: string, listener: (...args: unknown[]) => void) => () => void;
    };
  };
  RewardedAdEventType: { LOADED: string; EARNED_REWARD: string };
  AdEventType: { CLOSED: string; ERROR: string };
  TestIds: { REWARDED: string };
};

function loadAdsModule(): MobileAdsModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-google-mobile-ads') as MobileAdsModule;
  } catch {
    return null;
  }
}

export async function ensureAdsInitialized(): Promise<void> {
  if (mobileAdsInitialized) return;
  const mod = loadAdsModule();
  if (!mod) return;
  try {
    await mod.default().initialize();
    mobileAdsInitialized = true;
  } catch {
    // Ignore init failures in unsupported environments (e.g. web)
  }
}

let activeAdPromise: Promise<{ shown: boolean; earned: boolean }> | null = null;

/**
 * Displays a single Google AdMob Rewarded Ad (single-flight locked so tapping
 * multiple times never opens duplicate ads).
 */
export async function showRewardedAdGate(): Promise<{ shown: boolean; earned: boolean }> {
  if (activeAdPromise) {
    return activeAdPromise;
  }

  activeAdPromise = runRewardedAdOnce().finally(() => {
    activeAdPromise = null;
  });
  return activeAdPromise;
}

async function runRewardedAdOnce(): Promise<{ shown: boolean; earned: boolean }> {
  const mod = loadAdsModule();
  if (!mod) {
    return { shown: false, earned: true };
  }

  await ensureAdsInitialized();
  const unitId = __DEV__ ? mod.TestIds.REWARDED : DEFAULT_TEST_REWARDED_ID;

  return new Promise((resolve) => {
    let settled = false;
    let earned = false;
    const unsubs: Array<() => void> = [];

    const finish = (shown: boolean, gotReward: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubs.forEach((fn) => {
        try {
          fn();
        } catch {
          // ignore
        }
      });
      resolve({ shown, earned: gotReward });
    };

    // Safety timeout so UI never hangs if ad network doesn't respond
    const timer = setTimeout(() => finish(false, true), 9000);

    try {
      const rewarded = mod.RewardedAd.createForAdRequest(unitId, {
        requestNonPersonalizedAdsOnly: true,
      });

      unsubs.push(
        rewarded.addAdEventListener(mod.RewardedAdEventType.LOADED, () => {
          rewarded.show().catch(() => finish(false, true));
        })
      );
      unsubs.push(
        rewarded.addAdEventListener(mod.RewardedAdEventType.EARNED_REWARD, () => {
          earned = true;
        })
      );
      unsubs.push(
        rewarded.addAdEventListener(mod.AdEventType.CLOSED, () => {
          finish(true, earned || true);
        })
      );
      unsubs.push(
        rewarded.addAdEventListener(mod.AdEventType.ERROR, () => {
          finish(false, true);
        })
      );

      rewarded.load();
    } catch {
      finish(false, true);
    }
  });
}
