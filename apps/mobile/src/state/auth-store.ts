import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { UserProfile } from '@styleai/shared-types';
import { apiClient } from '../services/api';

const ACCESS_KEY = 'styleai_access_token';
const REFRESH_KEY = 'styleai_refresh_token';

interface AuthState {
  user: UserProfile | null;
  accessToken: string | null;
  isGuest: boolean;
  hydrated: boolean;
  activeSourceAssetId: string | null;
  activeSourcePreviewUri: string | null;
  activeFaceShape: string | null;
  selectedTryOnHairstyleId: string | null;
  hydrate: () => Promise<void>;
  setSession: (accessToken: string, refreshToken: string, user: UserProfile) => Promise<void>;
  enterGuestMode: () => void;
  signOut: () => Promise<void>;
  setActiveSourceAsset: (assetId: string | null, previewUri?: string | null) => void;
  setActiveFaceShape: (faceShape: string | null) => void;
  setSelectedTryOnHairstyleId: (id: string | null) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  isGuest: false,
  hydrated: false,
  activeSourceAssetId: null,
  activeSourcePreviewUri: null,
  activeFaceShape: null,
  selectedTryOnHairstyleId: null,

  hydrate: async () => {
    apiClient.setRefreshHandler(async () => {
      try {
        const storedRefresh = await SecureStore.getItemAsync(REFRESH_KEY);
        if (!storedRefresh) return null;
        const refreshed = await apiClient.post<{
          accessToken: string;
          refreshToken: string;
        }>('/auth/refresh', { refreshToken: storedRefresh });
        await SecureStore.setItemAsync(ACCESS_KEY, refreshed.accessToken);
        await SecureStore.setItemAsync(REFRESH_KEY, refreshed.refreshToken);
        set({ accessToken: refreshed.accessToken, isGuest: false });
        return refreshed.accessToken;
      } catch {
        await SecureStore.deleteItemAsync(ACCESS_KEY);
        await SecureStore.deleteItemAsync(REFRESH_KEY);
        apiClient.setAccessToken(null);
        set({ accessToken: null, user: null, isGuest: false });
        return null;
      }
    });

    try {
      const token = await SecureStore.getItemAsync(ACCESS_KEY);
      if (token) {
        apiClient.setAccessToken(token);
        const me = await apiClient.get<{ user: UserProfile }>('/users/me');
        set({ accessToken: token, user: me.user, isGuest: false, hydrated: true });
        return;
      }
    } catch {
      await SecureStore.deleteItemAsync(ACCESS_KEY);
      await SecureStore.deleteItemAsync(REFRESH_KEY);
      apiClient.setAccessToken(null);
    }
    set({ hydrated: true });
  },

  setSession: async (accessToken, refreshToken, user) => {
    await SecureStore.setItemAsync(ACCESS_KEY, accessToken);
    await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
    apiClient.setAccessToken(accessToken);
    set({ accessToken, user, isGuest: false });
  },

  enterGuestMode: () => {
    apiClient.setAccessToken(null);
    set({ isGuest: true, user: null, accessToken: null });
  },

  signOut: async () => {
    const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY);
    if (refreshToken) {
      try {
        await apiClient.post('/auth/logout', { refreshToken });
      } catch {
        // ignore network errors on logout
      }
    }
    await SecureStore.deleteItemAsync(ACCESS_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
    apiClient.setAccessToken(null);
    set({ accessToken: null, user: null, isGuest: false, activeSourceAssetId: null, activeSourcePreviewUri: null });
  },

  setActiveSourceAsset: (assetId, previewUri) =>
    set((state) => ({
      activeSourceAssetId: assetId,
      activeSourcePreviewUri: previewUri !== undefined ? previewUri : state.activeSourcePreviewUri,
    })),
  setActiveFaceShape: (faceShape) => set({ activeFaceShape: faceShape }),
  setSelectedTryOnHairstyleId: (id) => set({ selectedTryOnHairstyleId: id }),
}));
