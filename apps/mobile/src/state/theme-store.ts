import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { darkColors, lightColors, ThemeColors } from '../theme/tokens';

export type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'styleai_theme_mode';

interface ThemeState {
  mode: ThemeMode;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setMode: (mode: ThemeMode) => Promise<void>;
  toggleMode: () => Promise<void>;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'dark',
  hydrated: false,
  hydrate: async () => {
    try {
      const saved = await SecureStore.getItemAsync(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') {
        set({ mode: saved, hydrated: true });
        return;
      }
    } catch {
      // ignore storage errors
    }
    set({ hydrated: true });
  },
  setMode: async (mode) => {
    set({ mode });
    try {
      await SecureStore.setItemAsync(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  },
  toggleMode: async () => {
    const next: ThemeMode = get().mode === 'dark' ? 'light' : 'dark';
    await get().setMode(next);
  },
}));

export function useThemeColors(): ThemeColors {
  const mode = useThemeStore((s) => s.mode);
  return mode === 'light' ? lightColors : darkColors;
}
