import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import type { ThemeColor } from '@/theme/tokens';
import { pressStyles, Tappable } from './tappable';
import { ICON_BUTTON_SIZE } from './radius';

export interface IconButtonProps {
  icon: ReactNode;
  label: string;
  onPress: () => void;
  tone?: ThemeColor;
  size?: number;
  disabled?: boolean;
  testID?: string;
  accessibilityHint?: string;
}

export function IconButton({
  icon,
  label,
  onPress,
  tone,
  size = ICON_BUTTON_SIZE,
  disabled = false,
  testID,
  accessibilityHint,
}: IconButtonProps) {
  const theme = useTheme();

  return (
    <Tappable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityRole="button"
      renderedSize={size}
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tone ? theme[tone] : theme.surfaceSunken,
        },
        disabled && styles.disabled,
      ]}
      pressedStyle={pressStyles.dimmed}>
      {icon}
    </Tappable>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
});
