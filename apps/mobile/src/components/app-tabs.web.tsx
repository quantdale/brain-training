/**
 * CORTEX — Sculpted Floating Web Navigation Dock.
 */
import {
  Tabs,
  TabList,
  TabTrigger,
  TabSlot,
  type TabTriggerSlotProps,
  type TabListProps,
} from 'expo-router/ui';
import { Compass, Flame, Radar, Sliders, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useCortexTheme } from '@/reboot/theme';
import { Fonts } from '@/theme/tokens';

const CHAPTERS = [
  { name: 'index', href: '/' as const, label: 'Today', testID: 'tab-home', number: '01', Icon: Flame },
  { name: 'games', href: '/games' as const, label: 'Explore', testID: 'tab-games', number: '02', Icon: Compass },
  { name: 'progress', href: '/progress' as const, label: 'Atlas', testID: 'tab-progress', number: '03', Icon: Radar },
  { name: 'profile', href: '/profile' as const, label: 'Studio', testID: 'tab-profile', number: '04', Icon: Sliders },
] as const;

export default function AppTabs() {
  return (
    <Tabs>
      <TabSlot style={{ height: '100%' }} />
      <TabList asChild>
        <CortexWebDock>
          {CHAPTERS.map((tab) => (
            <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
              <DockButton
                testID={tab.testID}
                label={tab.label}
                number={tab.number}
                Icon={tab.Icon}
              />
            </TabTrigger>
          ))}
        </CortexWebDock>
      </TabList>
    </Tabs>
  );
}

type DockButtonProps = TabTriggerSlotProps & {
  testID: string;
  label: string;
  number: string;
  Icon: LucideIcon;
};

export function DockButton({
  testID,
  label,
  number,
  Icon,
  isFocused,
  ...props
}: DockButtonProps) {
  const p = useCortexTheme();
  return (
    <Pressable
      {...props}
      testID={testID}
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      style={({ pressed }) => [
        styles.item,
        {
          backgroundColor: isFocused ? p.phosphor : 'transparent',
          opacity: pressed ? 0.8 : 1,
        },
      ]}>
      <Icon
        size={16}
        strokeWidth={2.3}
        color={isFocused ? p.phosphorInk : p.stageMuted}
      />
      <View style={styles.textGroup}>
        <Text
          style={{
            fontFamily: Fonts.mono,
            fontSize: 9,
            fontWeight: '800',
            letterSpacing: 1,
            color: isFocused ? p.phosphorInk : p.stageMuted,
            opacity: isFocused ? 0.85 : 0.7,
          }}>
          {number}
        </Text>
        <Text
          style={{
            fontFamily: Fonts.sans,
            fontSize: 12,
            fontWeight: isFocused ? '800' : '600',
            color: isFocused ? p.phosphorInk : p.stageInk,
          }}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

export function CortexWebDock(props: TabListProps) {
  const p = useCortexTheme();
  return (
    <View {...props} style={styles.outer}>
      <View
        style={[
          styles.dock,
          {
            backgroundColor: p.stage,
            borderColor: p.dark ? p.ruleStrong : 'rgba(216,255,90,0.28)',
          },
        ]}>
        {props.children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    bottom: 14,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 14,
    pointerEvents: 'box-none',
  },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 6,
    borderRadius: 18,
    borderWidth: 1.5,
    width: '100%',
    maxWidth: 420,
    gap: 4,
    boxShadow: '0 10px 28px rgba(10, 15, 18, 0.34)',
  },
  item: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  textGroup: {
    alignItems: 'flex-start',
  },
});
