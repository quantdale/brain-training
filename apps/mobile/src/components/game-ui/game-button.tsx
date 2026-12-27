import { memo, type Ref } from 'react';
import { View, type AccessibilityRole, type StyleProp, type ViewStyle } from 'react-native';

import { Button } from '@/components/ui';
import type { ButtonVariant } from '@/components/ui/button';
import { Spacing } from '@/constants/theme';

export type GameButtonVariant = 'primary' | 'secondary' | 'danger';

export interface GameButtonProps {
  label: string;
  sublabel?: string;
  testID: string;
  onPress: () => void;
  variant?: GameButtonVariant;
  small?: boolean;
  disabled?: boolean;
  selected?: boolean;
  hint?: string;
  accessibilityRole?: AccessibilityRole;
  ref?: Ref<View>;
  style?: StyleProp<ViewStyle>;
}

function resolveVariant(variant: GameButtonVariant, selected: boolean): ButtonVariant {
  if (selected) return 'primary';
  return variant;
}

export const GameButton = memo(function GameButton({
  label,
  sublabel,
  testID,
  onPress,
  variant = 'primary',
  small = false,
  disabled = false,
  selected = false,
  hint,
  accessibilityRole,
  ref,
  style,
}: GameButtonProps) {
  return (
    <Button
      ref={ref}
      label={label}
      sublabel={sublabel}
      testID={testID}
      onPress={onPress}
      variant={resolveVariant(variant, selected)}
      size={small ? 'sm' : 'md'}
      disabled={disabled}
      fullWidth={false}
      accessibilityRole={accessibilityRole}
      accessibilityHint={hint}
      accessibilityState={{ disabled, selected }}
      style={[small ? styles.buttonSmall : styles.button, style]}
    />
  );
});

const styles: { button: ViewStyle; buttonSmall: ViewStyle } = {
  button: {
    minWidth: 120,
    paddingHorizontal: Spacing.four,
  },
  buttonSmall: {
    paddingHorizontal: Spacing.four,
  },
};
