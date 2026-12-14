/**
 * CORTEX — Sculpted 4-Chapter Native Navigation Dock.
 */
import { Tabs } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Compass, Flame, Radar, Sliders } from 'lucide-react-native';
import { Platform, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSettings } from '@/components/settings/settings-provider';
import { useCortexTheme } from '@/reboot/theme';
import { Fonts } from '@/theme/tokens';

const CHAPTERS = [
  { name: 'index', label: 'Today', id: 'tab-home', number: '01', Icon: Flame },
  { name: 'games', label: 'Explore', id: 'tab-games', number: '02', Icon: Compass },
  { name: 'progress', label: 'Atlas', id: 'tab-progress', number: '03', Icon: Radar },
  { name: 'profile', label: 'Studio', id: 'tab-profile', number: '04', Icon: Sliders },
] as const;

export function nativeTabLabelFontSize(fontScale: number): number {
  return fontScale >= 1.5 ? 10 : 11;
}

export default function AppTabs() {
  const p = useCortexTheme();
  const { settings } = useSettings();
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const labelSize = nativeTabLabelFontSize(fontScale);

  return (
    <Tabs
      backBehavior="history"
      screenListeners={{
        tabPress: () => {
          if (settings.haptics && Platform.OS !== 'web') {
            void Haptics.selectionAsync().catch(() => {});
          }
        },
      }}
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: p.ink,
        tabBarInactiveTintColor: p.muted,
        tabBarStyle: {
          height: 68 + insets.bottom,
          backgroundColor: p.vellum,
          borderTopWidth: 1,
          borderTopColor: p.rule,
          elevation: 0,
          paddingTop: 6,
        },
        tabBarItemStyle: {
          paddingBottom: 4,
        },
      }}>
      {CHAPTERS.map(({ name, label, id, number, Icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: label,
            tabBarAccessibilityLabel: label,
            tabBarButtonTestID: id,
            tabBarIcon: ({ focused }) => (
              <View
                pointerEvents="none"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 11,
                  paddingVertical: 5,
                  borderRadius: 10,
                  backgroundColor: focused ? p.phosphor : 'transparent',
                }}>
                <Icon
                  size={15}
                  strokeWidth={2.3}
                  color={focused ? p.phosphorInk : p.muted}
                />
                <Text
                  style={{
                    fontFamily: Fonts.mono,
                    fontSize: 11,
                    fontWeight: '800',
                    color: focused ? p.phosphorInk : p.muted,
                  }}>
                  {number}
                </Text>
              </View>
            ),
            tabBarLabel: ({ focused }) => (
              <Text
                maxFontSizeMultiplier={1.3}
                style={{
                  fontFamily: Fonts.sans,
                  fontSize: labelSize,
                  fontWeight: focused ? '800' : '600',
                  color: focused ? p.ink : p.muted,
                  marginTop: 2,
                }}>
                {label}
              </Text>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
