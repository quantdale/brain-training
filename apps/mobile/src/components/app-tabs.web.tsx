/**
 * PRISM — Floating Translucent Pill Navigation Dock (Web).
 * Matches the native sculptural floating obsidian/alabaster pill 1:1.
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
import { Activity, Compass, Gem, Sparkles, Zap } from 'lucide-react-native';
import { forwardRef, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PrismFonts, usePrismTheme } from '@/prism/theme';

const DESTINATIONS = [
  { name: 'index', href: '/' as const, label: 'Today', id: 'tab-home', Icon: Sparkles },
  { name: 'flow', href: '/flow' as const, label: 'Flow', id: 'tab-flow', Icon: Zap },
  { name: 'games', href: '/games' as const, label: 'Worlds', id: 'tab-games', Icon: Compass },
  { name: 'progress', href: '/progress' as const, label: 'Mind', id: 'tab-progress', Icon: Activity },
  { name: 'profile', href: '/profile' as const, label: 'Vault', id: 'tab-profile', Icon: Gem },
] as const;

type IconComp = ComponentType<{ size?: number; strokeWidth?: number; color?: string }>;

const DockTrigger = forwardRef<
  View,
  TabTriggerSlotProps & { label: string; Icon: IconComp; testID: string }
>(function DockTrigger({ isFocused, label, Icon, testID, ...rest }, ref) {
  const p = usePrismTheme();
  return (
    <Pressable
      ref={ref}
      {...rest}
      testID={testID}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!isFocused }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.dockItem,
        isFocused
          ? [styles.dockItemActive, { backgroundColor: p.dockActivePill }]
          : null,
        pressed && !isFocused ? { opacity: 0.7 } : null,
      ]}>
      <Icon
        size={18}
        strokeWidth={isFocused ? 2.4 : 1.9}
        color={isFocused ? p.dockActiveInk : p.dockIdleInk}
      />
      {isFocused ? (
        <Text
          numberOfLines={1}
          style={[
            styles.dockActiveLabel,
            { color: p.dockActiveInk, fontFamily: PrismFonts.sans },
          ]}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
});

function PrismWebDock({ children }: TabListProps) {
  const p = usePrismTheme();
  return (
    <View pointerEvents="box-none" style={styles.dockOuter}>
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
        {children}
      </View>
    </View>
  );
}

export default function AppTabsWeb() {
  return (
    <Tabs>
      <TabSlot style={{ height: '100%' }} />
      <TabList asChild>
        <PrismWebDock>
          {DESTINATIONS.map((dest) => (
            <TabTrigger key={dest.name} name={dest.name} href={dest.href as Href} asChild>
              <DockTrigger label={dest.label} Icon={dest.Icon} testID={dest.id} />
            </TabTrigger>
          ))}
        </PrismWebDock>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  dockOuter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 18,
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
