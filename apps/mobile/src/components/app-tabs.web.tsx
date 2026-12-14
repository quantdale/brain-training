/**
 * BRIO — Consumer Bottom Navigation Bar (Web).
 * Matches the native grounded tactile tab bar 1:1.
 * Note: `<TabList asChild>` must be a direct child of `<Tabs>` for expo-router/ui.
 */
import type { Href } from 'expo-router';
import {
  TabList,
  Tabs,
  TabSlot,
  TabTrigger,
  type TabListProps,
  type TabTriggerSlotProps,
} from 'expo-router/ui';
import { BarChart3, Gamepad2, Home, User, Zap } from 'lucide-react-native';
import { forwardRef, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, useBrioTheme } from '@/brio/theme';

const DESTINATIONS = [
  { name: 'index', href: '/' as const, label: 'Today', id: 'tab-home', Icon: Home },
  { name: 'flow', href: '/flow' as const, label: 'Blitz', id: 'tab-flow', Icon: Zap },
  { name: 'games', href: '/games' as const, label: 'Games', id: 'tab-games', Icon: Gamepad2 },
  { name: 'progress', href: '/progress' as const, label: 'Stats', id: 'tab-progress', Icon: BarChart3 },
  { name: 'profile', href: '/profile' as const, label: 'You', id: 'tab-profile', Icon: User },
] as const;

type IconComp = ComponentType<{ size?: number; strokeWidth?: number; color?: string }>;

const NavTrigger = forwardRef<
  View,
  TabTriggerSlotProps & { label: string; Icon: IconComp; testID: string; isBlitz: boolean }
>(function NavTrigger({ isFocused, label, Icon, testID, isBlitz, ...rest }, ref) {
  const t = useBrioTheme();
  const activeColor = isBlitz ? t.amber : t.navActiveInk;
  const activeBg = isBlitz ? t.amberSoft : t.navActiveBg;

  return (
    <Pressable
      ref={ref}
      {...rest}
      testID={testID}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!isFocused }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tabItem, pressed ? { opacity: 0.72 } : null]}>
      <View
        style={[
          styles.iconPill,
          isFocused ? { backgroundColor: activeBg } : null,
        ]}>
        <Icon
          size={21}
          strokeWidth={isFocused ? 2.5 : 2}
          color={isFocused ? activeColor : t.navIdleInk}
        />
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.tabLabel,
          {
            color: isFocused ? activeColor : t.navIdleInk,
            fontWeight: isFocused ? '800' : '600',
            fontFamily: BrioFonts.sans,
          },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
});

function BrioWebTabBar({ children }: TabListProps) {
  const t = useBrioTheme();
  return (
    <View
      style={[
        styles.barOuter,
        {
          backgroundColor: t.navBg,
          borderTopColor: t.navBorder,
        },
      ]}>
      <View style={styles.barInner}>{children}</View>
    </View>
  );
}

export default function AppTabsWeb() {
  return (
    <Tabs style={{ flex: 1 }}>
      <TabSlot style={{ flex: 1 }} />
      <TabList asChild>
        <BrioWebTabBar>
          {DESTINATIONS.map((dest) => (
            <TabTrigger key={dest.name} name={dest.name} href={dest.href as Href} asChild>
              <NavTrigger
                label={dest.label}
                Icon={dest.Icon}
                testID={dest.id}
                isBlitz={dest.name === 'flow'}
              />
            </TabTrigger>
          ))}
        </BrioWebTabBar>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  barOuter: {
    borderTopWidth: 1.5,
    paddingTop: 8,
    paddingBottom: 12,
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
