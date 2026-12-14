/**
 * PRISM — Floating Translucent Pill Navigation Dock (Native).
 *
 * Replaces boxy tab chrome with a sculpted floating obsidian/alabaster pill
 * hovering gracefully over the canvas. Five clean destinations:
 *   Today · Flow · Worlds · Mind · Vault
 */
import { Tabs } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Activity, Compass, Gem, Sparkles, Zap } from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSettings } from '@/components/settings/settings-provider';
import { PrismFonts, usePrismTheme } from '@/prism/theme';

const DESTINATIONS = [
  { name: 'index', label: 'Today', id: 'tab-home', Icon: Sparkles },
  { name: 'flow', label: 'Flow', id: 'tab-flow', Icon: Zap },
  { name: 'games', label: 'Worlds', id: 'tab-games', Icon: Compass },
  { name: 'progress', label: 'Mind', id: 'tab-progress', Icon: Activity },
  { name: 'profile', label: 'Vault', id: 'tab-profile', Icon: Gem },
] as const;

export function nativeTabLabelFontSize(fontScale: number): number {
  return fontScale >= 1.5 ? 10 : 11;
}

interface DockTabBarProps {
  state: {
    index: number;
    routes: readonly { key: string; name: string; params?: object }[];
  };
  descriptors: Record<string, { options: { tabBarAccessibilityLabel?: string } }>;
  navigation: {
    emit: (event: { type: 'tabPress'; target: string; canPreventDefault: boolean }) => {
      defaultPrevented: boolean;
    };
    navigate: (name: string, params?: object) => void;
  };
}

function FloatingPrismDock({ state, descriptors, navigation }: DockTabBarProps) {
  const p = usePrismTheme();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.dockOuter,
        {
          bottom: Math.max(insets.bottom, 12) + 6,
        },
      ]}>
      <View
        style={[
          styles.dockPill,
          {
            backgroundColor: p.dockBg,
            borderColor: p.dockBorder,
            boxShadow: p.dark
              ? '0 16px 40px rgba(0, 0, 0, 0.72)'
              : '0 14px 36px rgba(12, 13, 17, 0.14)',
          },
        ]}>
        {state.routes.map((route, index) => {
          const dest = DESTINATIONS.find((d) => d.name === route.name);
          if (!dest) return null;
          const focused = state.index === index;
          const { options } = descriptors[route.key];
          const Icon = dest.Icon;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!focused && !event.defaultPrevented) {
              if (settings.haptics && Platform.OS !== 'web') {
                void Haptics.selectionAsync().catch(() => {});
              }
              navigation.navigate(route.name, route.params);
            }
          };

          return (
            <Pressable
              key={route.key}
              testID={dest.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? dest.label}
              onPress={onPress}
              style={({ pressed }) => [
                styles.dockItem,
                focused
                  ? [
                      styles.dockItemActive,
                      { backgroundColor: p.dockActivePill },
                    ]
                  : null,
                pressed && !focused ? { opacity: 0.7 } : null,
              ]}>
              <Icon
                size={18}
                strokeWidth={focused ? 2.4 : 1.9}
                color={focused ? p.dockActiveInk : p.dockIdleInk}
              />
              {focused ? (
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={[
                    styles.dockActiveLabel,
                    {
                      color: p.dockActiveInk,
                      fontFamily: PrismFonts.sans,
                    },
                  ]}>
                  {dest.label}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function AppTabs() {
  return (
    <Tabs
      backBehavior="history"
      tabBar={(props) => <FloatingPrismDock {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
      }}>
      {DESTINATIONS.map(({ name, label, id }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: label,
            tabBarAccessibilityLabel: label,
            tabBarButtonTestID: id,
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  dockOuter: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 16,
    zIndex: 50,
  },
  dockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    padding: 6,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 380,
    width: '100%',
  },
  dockItem: {
    minHeight: 46,
    minWidth: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  dockItemActive: {
    paddingHorizontal: 16,
  },
  dockActiveLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
});
