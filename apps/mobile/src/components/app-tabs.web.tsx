/**
 * Brain Training — Floating Sculpted Game Dock (Web).
 * Matches the native floating dock 1:1 so the painted world horizon glows
 * seamlessly underneath the translucent capsule dock.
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
import { Compass, Map, Shield, Sparkles, Zap } from 'lucide-react-native';
import { forwardRef, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, useBrioTheme } from '@/brio/theme';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';

const DESTINATIONS = [
  { name: 'index', href: '/' as const, label: 'Quest', id: 'tab-home', Icon: Compass },
  { name: 'flow', href: '/flow' as const, label: 'Blitz', id: 'tab-flow', Icon: Zap },
  { name: 'games', href: '/games' as const, label: 'Worlds', id: 'tab-games', Icon: Map },
  { name: 'progress', href: '/progress' as const, label: 'Atlas', id: 'tab-progress', Icon: Sparkles },
  { name: 'profile', href: '/profile' as const, label: 'Camp', id: 'tab-profile', Icon: Shield },
] as const;

type IconComp = ComponentType<{ size?: number; strokeWidth?: number; color?: string }>;

const NavTrigger = forwardRef<
  View,
  TabTriggerSlotProps & { label: string; Icon: IconComp; testID: string }
>(function NavTrigger({ isFocused, label, Icon, testID, ...rest }, ref) {
  const t = useBrioTheme();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  return (
    <Pressable
      ref={ref}
      {...rest}
      testID={testID}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!isFocused }}
      accessibilityLabel={label}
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
          isFocused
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
          strokeWidth={isFocused ? 2.4 : 1.9}
          color={isFocused ? t.navActiveInk : t.navIdleInk}
        />
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.tabLabel,
          {
            color: isFocused ? t.navActiveInk : t.navIdleInk,
            fontWeight: isFocused ? '700' : '600',
            fontFamily: BrioFonts.sans,
          },
        ]}>
        {label}
      </Text>
    </Pressable>
  );
});

function GameWebFloatingDock({ children }: TabListProps) {
  const t = useBrioTheme();
  return (
    <View style={[styles.dockWrap, { pointerEvents: 'box-none' }]}>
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
        {children}
      </View>
    </View>
  );
}

export default function AppTabsWeb() {
  return (
    <Tabs style={{ flex: 1 }}>
      <TabSlot style={{ flex: 1 }} />
      <TabList asChild>
        <GameWebFloatingDock>
          {DESTINATIONS.map((dest) => (
            <TabTrigger key={dest.name} name={dest.name} href={dest.href as Href} asChild>
              <NavTrigger label={dest.label} Icon={dest.Icon} testID={dest.id} />
            </TabTrigger>
          ))}
        </GameWebFloatingDock>
      </TabList>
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
    paddingBottom: 12,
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
