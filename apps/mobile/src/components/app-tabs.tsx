/**
 * BRIO — Consumer Bottom Navigation Bar (Native).
 *
 * Crisp, joyful, grounded tab bar (Brilliant × Elevate × Duolingo) with a soft
 * active pill highlight, tactile spring feedback, and five unmistakable destinations:
 *   Today · Blitz · Games · Stats · You
 */
import { Tabs } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { BarChart3, Gamepad2, Home, User, Zap } from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrioFonts, useBrioTheme } from '@/brio/theme';
import { useSettings } from '@/components/settings/settings-provider';

const DESTINATIONS = [
  { name: 'index', label: 'Today', id: 'tab-home', Icon: Home },
  { name: 'flow', label: 'Blitz', id: 'tab-flow', Icon: Zap },
  { name: 'games', label: 'Games', id: 'tab-games', Icon: Gamepad2 },
  { name: 'progress', label: 'Stats', id: 'tab-progress', Icon: BarChart3 },
  { name: 'profile', label: 'You', id: 'tab-profile', Icon: User },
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

function BrioBottomNav({ state, descriptors, navigation }: DockTabBarProps) {
  const t = useBrioTheme();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.barOuter,
        {
          backgroundColor: t.navBg,
          borderTopColor: t.navBorder,
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}>
      <View style={styles.barInner}>
        {state.routes.map((route, index) => {
          const dest = DESTINATIONS.find((d) => d.name === route.name);
          if (!dest) return null;
          const focused = state.index === index;
          const { options } = descriptors[route.key];
          const Icon = dest.Icon;
          const isBlitz = dest.name === 'flow';

          const activeColor = isBlitz ? t.amber : t.navActiveInk;
          const activeBg = isBlitz ? t.amberSoft : t.navActiveBg;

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
                pressed ? { opacity: 0.72 } : null,
              ]}>
              <View
                style={[
                  styles.iconPill,
                  focused ? { backgroundColor: activeBg } : null,
                ]}>
                <Icon
                  size={21}
                  strokeWidth={focused ? 2.5 : 2}
                  color={focused ? activeColor : t.navIdleInk}
                />
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={[
                  styles.tabLabel,
                  {
                    color: focused ? activeColor : t.navIdleInk,
                    fontWeight: focused ? '800' : '600',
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
      tabBar={(props) => <BrioBottomNav {...props} />}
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
  barOuter: {
    borderTopWidth: 1.5,
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  barInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 48,
  },
  iconPill: {
    width: 48,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: -0.1,
  },
});
