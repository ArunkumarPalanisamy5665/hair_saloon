export const darkColors = {
  bg: '#07070A',
  surface: '#121218',
  surfaceElevated: '#1B1B24',
  surfaceGlass: 'rgba(24, 24, 34, 0.94)',
  border: '#272736',
  borderAccent: 'rgba(139, 92, 246, 0.48)',
  primary: '#8B5CF6',
  primaryLight: '#A78BFA',
  primaryMuted: 'rgba(139, 92, 246, 0.20)',
  gold: '#F59E0B',
  goldMuted: 'rgba(245, 158, 11, 0.16)',
  text: '#FAFAFC',
  textSecondary: '#D4D4D8',
  textMuted: '#9CA3AF',
  success: '#10B981',
  successMuted: 'rgba(16, 185, 129, 0.16)',
  warning: '#F59E0B',
  danger: '#EF4444',
  dangerMuted: 'rgba(239, 68, 68, 0.16)',
  tabBarShadow: '#000000',
};

export const lightColors: typeof darkColors = {
  bg: '#F4F3F8',
  surface: '#FFFFFF',
  surfaceElevated: '#ECEAF4',
  surfaceGlass: 'rgba(255, 255, 255, 0.96)',
  border: '#DDD9EC',
  borderAccent: 'rgba(124, 58, 237, 0.38)',
  primary: '#7C3AED',
  primaryLight: '#6D28D9',
  primaryMuted: 'rgba(124, 58, 237, 0.13)',
  gold: '#D97706',
  goldMuted: 'rgba(217, 119, 6, 0.14)',
  text: '#13111C',
  textSecondary: '#3B3752',
  textMuted: '#6B6682',
  success: '#059669',
  successMuted: 'rgba(5, 150, 105, 0.13)',
  warning: '#D97706',
  danger: '#DC2626',
  dangerMuted: 'rgba(220, 38, 38, 0.13)',
  tabBarShadow: '#4C1D95',
};

export type ThemeColors = typeof darkColors;

// Default export preserved for static StyleSheet references
export const colors = darkColors;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 22,
  xl: 32,
};

export const radius = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 26,
  full: 999,
};
