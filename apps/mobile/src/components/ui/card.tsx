/**
 * `Card` — BRIO tactile consumer surface primitive.
 *
 * Crisp rounded 18–22px corners with physical 3D bottom lip depth (`borderBottomWidth`)
 * so every screen and game across the entire 35-game catalog shares one unified,
 * tactile Daylight Studio / Midnight Arcade craft language.
 */

import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { Elevation, Spacing, type ElevationName, type ThemeColor } from '@/theme/tokens';
import { Tappable } from './tappable';
import type { FeedbackEvent } from '@/sdk';

export type CardVariant = 'plain' | 'outlined' | 'raised' | 'hero' | 'stage';
export type CardShape = 'block' | 'soft' | 'poster';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends Omit<ViewProps, 'style' | 'children' | 'hitSlop'> {
  children: ReactNode;
  variant?: CardVariant;
  shape?: CardShape;
  tone?: ThemeColor | null;
  padding?: CardPadding;
  onPress?: () => void;
  feedback?: FeedbackEvent | false;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

const PADDING: Record<CardPadding, number> = {
  none: 0,
  sm: Spacing.twoHalf,
  md: Spacing.three,
  lg: Spacing.four,
};

const ELEVATION_BY_VARIANT: Record<CardVariant, ElevationName> = {
  plain: 'card',
  outlined: 'none',
  raised: 'raised',
  hero: 'hero',
  stage: 'raised',
};

export function Card({
  children,
  variant = 'plain',
  shape = variant === 'hero' || variant === 'stage' ? 'soft' : 'block',
  tone = null,
  padding = 'md',
  onPress,
  feedback = 'tap',
  testID,
  accessibilityLabel,
  accessibilityHint,
  style,
  ...rest
}: CardProps) {
  const theme = useTheme();
  const surface: ViewStyle = {
    backgroundColor: tone
      ? theme[tone]
      : variant === 'stage'
        ? theme.stage
        : variant === 'hero'
          ? theme.surfaceRaised
          : theme.surface,
    borderRadius:
      shape === 'poster'
        ? 18
        : shape === 'soft' || variant === 'hero' || variant === 'stage'
          ? 22
          : 18,
    padding: PADDING[padding],
    ...Elevation[ELEVATION_BY_VARIANT[variant]],
    borderWidth: 1.5,
    borderColor: theme.border,
    borderBottomWidth: variant === 'stage' || variant === 'hero' || variant === 'raised' ? 4 : 3,
    borderBottomColor: theme.borderStrong,
  };

  if (onPress) {
    return (
      <Tappable
        testID={testID}
        onPress={onPress}
        feedback={feedback}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        style={[styles.card, surface, style]}
        pressedStyle={{
          backgroundColor: tone
            ? theme[tone]
            : variant === 'stage'
              ? theme.surfaceRaised
              : theme.backgroundSelected,
          opacity: 0.94,
        }}
        {...rest}>
        {children}
      </Tappable>
    );
  }

  return (
    <View
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={[styles.card, surface, style]}
      {...rest}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
  },
});
