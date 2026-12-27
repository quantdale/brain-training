import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { HAIRLINE, RADIUS_CAP } from './radius';
import { Tappable } from './tappable';

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  count?: number;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}

const CHIP_HEIGHT = MIN_TOUCH_TARGET;

export function Chip({
  label,
  selected = false,
  onPress,
  count,
  disabled = false,
  testID,
  accessibilityLabel,
}: ChipProps) {
  const theme = useTheme();
  const labelColor = selected ? 'accentOn' : 'textSecondary';
  const name = accessibilityLabel ?? (count !== undefined ? `${label}, ${count}` : label);

  const content = (
    <>
      <ThemedText type="label" themeColor={labelColor} numberOfLines={1}>
        {label}
      </ThemedText>
      {count !== undefined ? (
        <ThemedText type="caption" themeColor={labelColor} numberOfLines={1}>
          {String(count)}
        </ThemedText>
      ) : null}
    </>
  );

  const presentation = {
    backgroundColor: selected ? theme.accent : theme.surface,
    ...(selected ? null : { borderWidth: HAIRLINE, borderColor: theme.border }),
  };

  if (onPress === undefined) {
    return (
      <View testID={testID} style={[styles.base, presentation]}>
        {content}
      </View>
    );
  }

  return (
    <Tappable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={name}
      accessibilityState={{ selected, disabled }}
      renderedSize={CHIP_HEIGHT}
      style={[styles.base, presentation, disabled && styles.disabled]}
      pressedStyle={{ backgroundColor: selected ? theme.accentStrong : theme.backgroundSelected }}>
      {content}
    </Tappable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: RADIUS_CAP,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
});
