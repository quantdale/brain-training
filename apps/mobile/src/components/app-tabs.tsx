/**
 * Brain Training — Floating Sculpted Game Dock (Native).
 *
 * Hovers cleanly above the painted daylight/starlight game world so the
 * horizon islands and glowing water stay visible behind the dock.
 * Five destinations: Quest · Blitz · Worlds · Atlas · Camp
 */
import { Tabs } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Compass, Map, Shield, Sparkles, Zap } from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrioFonts, useBrioTheme } from '@/brio/theme';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import { useSettings } from '@/components/settings/settings-provider';

const DESTINATIONS = [
  { name: 'index', label: 'Quest', id: 'tab-home', Icon: Compass },
  { name: 'flow', label: 'Blitz', id: 'tab-flow', Icon: Zap },
  { name: 'games', label: 'Worlds', id: 'tab-games', Icon: Map },
  { name: 'progress', label: 'Atlas', id: 'tab-progress', Icon: Sparkles },
  { name: 'profile', label: 'Camp', id: 'tab-profile', Icon: Shield },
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
    emit: (event: { type: 'tabPress'; target: string; canPreventDefault: true }) => {
      defaultPrevented: boolean;
    };
    navigate: (name: string, params?: object) => void;
  };
}

function GameFloatingDock({ state, descriptors, navigation }: DockTabBarProps) {
  const t = useBrioTheme();
  const { settings } = useSettings();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.dockWrap,
        {
          paddingBottom: Math.max(insets.bottom, 10),
          pointerEvents: 'box-none',
        },
      ]}>
      <View
        style={[
          styles.dockPill,
          {
            backgroundColor: t.navBg,
            borderColor: t.navBorder,
            borderBottomColor: t.cardLip,
            boxShadow: t.dark
              ? '0 12px 32px rgba(3, 6, 20, 0.55)'
              : '0 10px 26px rgba(48, 34, 18, 0.14)',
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
                styles.tabItem,
                pressed
                  ? reduced
                    ? { opacity: 0.84 }
                    : { opacity: 0.78, transform: [{ scale: 0.94 }] }
                  : null,
              ]}>
              <View
                style={[
                  styles.iconCapsule,
                  focused
                    ? {
                        backgroundColor: t.navActiveBg,
                        borderColor: t.dark
                          ? 'rgba(255, 176, 161, 0.30)'
                          : 'rgba(198, 61, 39, 0.26)',
                      }
                    : null,
                ]}>
                <Icon
                  size={20}
                  strokeWidth={focused ? 2.4 : 1.9}
                  color={focused ? t.navActiveInk : t.navIdleInk}
                />
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? t.navActiveInk : t.navIdleInk,
                    fontWeight: focused ? '700' : '600',
                    fontFamily: BrioFonts.sans,
                  },
                ]}>
                {dest.label}
              </Text>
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
      tabBar={(props) => <GameFloatingDock {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        sceneStyle: { backgroundColor: 'transparent' },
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
  dockWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 4,
    alignItems: 'center',
  },
  dockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    maxWidth: 440,
    width: '100%',
    borderRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 3,
    paddingVertical: 7,
    paddingHorizontal: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 48,
  },
  iconCapsule: {
    width: 44,
    height: 30,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: 0.05,
  },
});
