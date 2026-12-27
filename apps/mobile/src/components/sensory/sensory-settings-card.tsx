import { Switch, View } from 'react-native';

import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import { useSettings } from '@/components/settings/settings-provider';
import { Radii, Spacing } from '@/constants/theme';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import type { SettingKey } from '@/components/settings/settings-provider';

const ROWS: { key: SettingKey; label: string; caption: string }[] = [
  { key: 'sfx', label: 'Sound effects', caption: 'Gameplay and UI sounds' },
  { key: 'haptics', label: 'Haptics', caption: 'Vibration feedback' },
];

const REDUCE_ANIMATIONS_ROW = {
  key: 'reduceAnimations',
  label: 'Reduce animations',
  caption: 'Minimal transitions and motion',
} as const;

export function SensorySettingsCard({ title = 'Settings' }: { title?: string }) {
  const { settings, setSetting } = useSettings();
  const { reduceAnimations, setReduceAnimations } = useReducedMotionSetting();
  return (
    <ThemedView type="surface" style={styles.card} testID="settings-card">
      <ThemedText type="headline">{title}</ThemedText>
      {ROWS.map((row) => (
        <View key={row.key} style={styles.row}>
          <View style={styles.text}>
            <ThemedText type="smallBold">{row.label}</ThemedText>
          </View>
          <Switch
            testID={`settings-${row.key}`}
            style={styles.toggle}
            value={settings[row.key]}
            onValueChange={(value) => setSetting(row.key, value)}
            accessibilityLabel={`${row.label}. ${row.caption}`}
          />
        </View>
      ))}
      <View style={styles.row}>
        <View style={styles.text}>
          <ThemedText type="smallBold">{REDUCE_ANIMATIONS_ROW.label}</ThemedText>
        </View>
        <Switch
          testID={`settings-${REDUCE_ANIMATIONS_ROW.key}`}
          style={styles.toggle}
          value={reduceAnimations}
          onValueChange={setReduceAnimations}
          accessibilityLabel={`${REDUCE_ANIMATIONS_ROW.label}. ${REDUCE_ANIMATIONS_ROW.caption}`}
        />
      </View>
    </ThemedView>
  );
}

const styles = {
  card: {
    borderRadius: Radii.medium,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  // INVARIANT: Expand Android's ~46x27dp intrinsic Switch frame (not scale) so focus and touch share a 48dp target.
  toggle: {
    minWidth: 48,
    minHeight: 48,
  },
  text: {
    flex: 1,
    gap: Spacing.half,
  },
} as const;
