import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors, useThemeStore } from '../../src/state/theme-store';
import { radius } from '../../src/theme/tokens';

type IoniconName = keyof typeof Ionicons.glyphMap;

const TAB_CONFIG: Record<
  string,
  { label: string; active: IoniconName; inactive: IoniconName }
> = {
  index: { label: 'Home', active: 'home', inactive: 'home-outline' },
  analyse: { label: 'Analyse', active: 'scan', inactive: 'scan-outline' },
  'try-on': { label: 'Try-On', active: 'sparkles', inactive: 'sparkles-outline' },
  profile: { label: 'Profile', active: 'person', inactive: 'person-outline' },
};

function FloatingTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const bottomOffset = Math.max(insets.bottom, 10);

  return (
    <View style={[styles.outerWrap, { bottom: bottomOffset }]} pointerEvents="box-none">
      <View
        style={[
          styles.bar,
          {
            backgroundColor: c.surface,
            borderColor: c.border,
            shadowColor: c.tabBarShadow,
          },
        ]}
      >
        {state.routes.map((route, idx) => {
          const cfg = TAB_CONFIG[route.name];
          if (!cfg) return null;
          const focused = state.index === idx;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="button"
              accessibilityState={focused ? { selected: true } : {}}
              accessibilityLabel={cfg.label}
              style={styles.tabBtn}
            >
              <View
                style={[
                  styles.iconPill,
                  focused && { backgroundColor: c.primaryMuted },
                ]}
              >
                <Ionicons
                  name={focused ? cfg.active : cfg.inactive}
                  size={20}
                  color={focused ? c.primary : c.textMuted}
                />
              </View>
              <Text
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? c.primary : c.textMuted,
                    fontWeight: focused ? '700' : '500',
                  },
                ]}
                numberOfLines={1}
              >
                {cfg.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function HeaderThemeToggle() {
  const mode = useThemeStore((s) => s.mode);
  const toggleMode = useThemeStore((s) => s.toggleMode);
  const c = useThemeColors();

  return (
    <Pressable
      onPress={() => void toggleMode()}
      accessibilityRole="button"
      accessibilityLabel="Toggle dark or light mode"
      style={({ pressed }) => [
        styles.themeBtn,
        {
          backgroundColor: c.surfaceElevated,
          borderColor: c.border,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <Ionicons
        name={mode === 'dark' ? 'sunny-outline' : 'moon-outline'}
        size={18}
        color={mode === 'dark' ? c.gold : c.primary}
      />
    </Pressable>
  );
}

export default function TabsLayout() {
  const c = useThemeColors();

  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        headerStyle: {
          backgroundColor: c.bg,
          borderBottomWidth: 1,
          borderBottomColor: c.border,
          elevation: 0,
          shadowOpacity: 0,
        },
        headerTitleStyle: {
          fontWeight: '800',
          fontSize: 19,
          color: c.text,
        },
        headerTintColor: c.text,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="analyse" options={{ title: 'Analyse' }} />
      <Tabs.Screen name="try-on" options={{ title: 'Try-On' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
      <Tabs.Screen name="stickers" options={{ href: null }} />
      <Tabs.Screen name="explore" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  bar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 66,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 8,
    elevation: 10,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
    ...(Platform.OS === 'android' ? { overflow: 'hidden' } : null),
  },
  tabBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconPill: {
    width: 44,
    height: 30,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.1,
  },
  themeBtn: {
    marginRight: 14,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
