/**
 * BRIO — Clean Elevate-Style Bottom Navigation Bar (Web).
 * Matches the native restrained tab bar 1:1.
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
import { BarChart3, Gamepad2, Home, Timer, User } from 'lucide-react-native';
import { forwardRef, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, useBrioTheme } from '@/brio/theme';

const DESTINATIONS = [
  { name: 'index', href: '/' as const, label: 'Today', id: 'tab-home', Icon: Home },
  { name: 'flow', href: '/flow' as const, label: 'Sprint', id: 'tab-flow', Icon: Timer },
  { name: 'games', href: '/games' as const, label: 'Games', id: 'tab-games', Icon: Gamepad2 },
  { name: 'progress', href: '/progress' as const, label: 'Stats', id: 'tab-progress', Icon: BarChart3 },
  { name: 'profile', href: '/profile' as const, label: 'Profile', id: 'tab-profile', Icon: User },
] as const;

type IconComp = ComponentType<{ size?: number; strokeWidth?: number; color?: string }>;

const NavTrigger = forwardRef<
  View,
  TabTriggerSlotProps & { label: string; Icon: IconComp; testID: string }
>(function NavTrigger({ isFocused, label, Icon, testID, ...rest }, ref) {
  const t = useBrioTheme();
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
          isFocused ? { backgroundColor: t.navActiveBg } : null,
        ]}>
        <Icon
          size={20}
          strokeWidth={isFocused ? 2.2 : 1.8}
          color={isFocused ? t.navActiveInk : t.navIdleInk}
        />
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.tabLabel,
          {
            color: isFocused ? t.navActiveInk : t.navIdleInk,
            fontWeight: isFocused ? '700' : '500',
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
              <NavTrigger label={dest.label} Icon={dest.Icon} testID={dest.id} />
            </TabTrigger>
          ))}
        </BrioWebTabBar>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  barOuter: {
    borderTopWidth: 1,
    paddingTop: 7,
    paddingBottom: 11,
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
    minHeight: 46,
  },
  iconPill: {
    width: 44,
    height: 30,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: -0.1,
  },
});
